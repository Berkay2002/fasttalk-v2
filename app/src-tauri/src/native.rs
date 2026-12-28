use fasttalk_runtime::{
    LoopbackHealthProbe, RestartPolicy, SupervisorError, WorkerSpec, WorkerStatus, WorkerSupervisor,
};
use serde::{Deserialize, Serialize};
use std::env::consts::EXE_SUFFIX;
use std::ffi::OsString;
use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::Duration;

pub(crate) const SETUP: &str = if cfg!(windows) {
    "scripts/Prepare-Desktop.ps1"
} else if cfg!(debug_assertions) {
    "scripts/prepare-desktop.sh"
} else {
    "scripts/prepare-desktop.sh --install"
};
pub(crate) const VOICE_SETUP: &str = if cfg!(windows) {
    SETUP
} else if cfg!(debug_assertions) {
    "scripts/prepare-desktop.sh --voice"
} else {
    "scripts/prepare-desktop.sh --voice --install"
};

pub const LLM_PORT: u16 = 18_080;
pub const SPEECH_PORT: u16 = 18_081;
pub const KOKORO_PORT: u16 = 18_082;
pub const LLM_BASE_URL: &str = "http://127.0.0.1:18080";
pub const SPEECH_BASE_URL: &str = "http://127.0.0.1:18081";
pub const SPEECH_REALTIME_URL: &str = "ws://127.0.0.1:18081/v1/realtime";
pub const KOKORO_BASE_URL: &str = "http://127.0.0.1:18082";

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RuntimeProfiles {
    schema_version: u32,
    default_profile: String,
    profiles: Vec<RuntimeProfile>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RuntimeProfileOption {
    pub id: String,
    pub display_name: String,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RuntimeProfile {
    pub id: String,
    pub display_name: String,
    pub minimum_gpu_memory_mi_b: u64,
    pub reserve_gpu_memory_mi_b: u64,
    pub measured_worker_memory_mi_b: MeasuredWorkerMemory,
    pub llm: LlmProfile,
    pub asr: ModelBinding,
    pub tts: TtsBinding,
    pub codec: ModelBinding,
    pub fallback_tts: ModelBinding,
    pub vad: ModelBinding,
    pub turn_detector: ModelBinding,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MeasuredWorkerMemory {
    pub with_preferred_tts: u64,
    pub with_fallback_tts: u64,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelBinding {
    pub group_id: String,
    pub artifact: String,
    pub legacy_path: PathBuf,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LlmProfile {
    #[serde(flatten)]
    pub model: ModelBinding,
    pub context_size: u32,
    pub parallel: u32,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TtsBinding {
    #[serde(flatten)]
    pub model: ModelBinding,
    pub tokenizer_artifact: String,
    pub tokenizer_legacy_path: PathBuf,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum PreferredTtsBackend {
    Magpie,
    Kokoro,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VramAdmission {
    pub startup_admitted: bool,
    pub profile_id: String,
    pub total_mib: Option<u64>,
    pub current_used_mib: Option<u64>,
    pub projected_warmed_mib: Option<u64>,
    pub limit_mib: u64,
    pub reserve_mib: u64,
    pub backend: PreferredTtsBackend,
    pub reason: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeRuntimeStatus {
    pub llm: Option<WorkerStatus>,
    pub speech: Option<WorkerStatus>,
    pub kokoro: Option<WorkerStatus>,
    pub profile_id: String,
    pub tts_backend: PreferredTtsBackend,
    pub vram_admission: VramAdmission,
}

pub struct NativeRuntime {
    root: PathBuf,
    profile: RuntimeProfile,
    models: NativeModelPaths,
    llm: Option<WorkerSupervisor>,
    speech: Option<WorkerSupervisor>,
    kokoro: Option<WorkerSupervisor>,
    vram_admission: VramAdmission,
}

#[derive(Clone, Debug)]
pub struct NativeModelPaths {
    pub qwen: PathBuf,
    pub asr: PathBuf,
    pub magpie: PathBuf,
    pub nanocodec: PathBuf,
    pub magpie_tokenizer: PathBuf,
    pub kokoro: PathBuf,
}

impl NativeRuntime {
    pub fn for_development_checkout() -> Self {
        let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
        Self::for_root(root)
    }

    pub fn for_development_profile(profile_id: &str) -> Result<Self, SupervisorError> {
        let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
        Self::for_root_profile(root, profile_id)
    }

    pub fn for_root(root: PathBuf) -> Self {
        let profile = default_runtime_profile();
        Self::with_profile(root, profile)
    }

    pub fn for_root_profile(root: PathBuf, profile_id: &str) -> Result<Self, SupervisorError> {
        let profile = named_runtime_profile(profile_id)?;
        Ok(Self::with_profile(root, profile))
    }

    fn with_profile(root: PathBuf, profile: RuntimeProfile) -> Self {
        let models = default_model_paths(&root, &profile);
        let vram_admission = fallback_admission(&profile, "GPU memory has not been measured yet");
        Self {
            root,
            profile,
            models,
            llm: None,
            speech: None,
            kokoro: None,
            vram_admission,
        }
    }

    pub fn select_profile(&mut self, profile_id: &str) -> Result<(), SupervisorError> {
        if self.llm.is_some() || self.speech.is_some() || self.kokoro.is_some() {
            return Err(SupervisorError::InvalidSpec(
                "cannot change runtime profile while native workers are running".to_owned(),
            ));
        }
        let profile = named_runtime_profile(profile_id)?;
        self.models = default_model_paths(&self.root, &profile);
        self.vram_admission = fallback_admission(&profile, "GPU memory has not been measured yet");
        self.profile = profile;
        Ok(())
    }

    #[must_use]
    pub fn profile(&self) -> &RuntimeProfile {
        &self.profile
    }

    pub fn configure_models(&mut self, models: NativeModelPaths) -> Result<(), SupervisorError> {
        if self.llm.is_some() || self.speech.is_some() || self.kokoro.is_some() {
            return Err(SupervisorError::InvalidSpec(
                "cannot change model paths while native workers are running".to_owned(),
            ));
        }
        self.models = models;
        Ok(())
    }

    pub fn start(&mut self) -> Result<NativeRuntimeStatus, SupervisorError> {
        if self.llm.is_some() || self.speech.is_some() || self.kokoro.is_some() {
            return self.poll();
        }
        self.vram_admission = admit_vram(&self.profile);
        if !self.vram_admission.startup_admitted {
            return Err(SupervisorError::InvalidSpec(format!(
                "runtime profile {} was not admitted: {}",
                self.profile.id, self.vram_admission.reason
            )));
        }
        let mut llm = self.build_llm()?;
        let mut speech = self.build_speech()?;
        let mut kokoro = self.build_kokoro()?;
        llm.start()?;
        if let Err(error) = speech.start() {
            let _ = llm.stop();
            return Err(error);
        }
        if let Err(error) = kokoro.start() {
            let _ = speech.stop();
            let _ = llm.stop();
            return Err(error);
        }
        self.llm = Some(llm);
        self.speech = Some(speech);
        self.kokoro = Some(kokoro);
        self.poll()
    }

    pub fn poll(&mut self) -> Result<NativeRuntimeStatus, SupervisorError> {
        Ok(NativeRuntimeStatus {
            llm: self.llm.as_mut().map(WorkerSupervisor::poll).transpose()?,
            speech: self
                .speech
                .as_mut()
                .map(WorkerSupervisor::poll)
                .transpose()?,
            kokoro: self
                .kokoro
                .as_mut()
                .map(WorkerSupervisor::poll)
                .transpose()?,
            profile_id: self.profile.id.clone(),
            tts_backend: self.vram_admission.backend,
            vram_admission: self.vram_admission.clone(),
        })
    }

    pub fn stop(&mut self) -> Result<NativeRuntimeStatus, SupervisorError> {
        if let Some(worker) = self.kokoro.as_mut() {
            worker.stop()?;
        }
        if let Some(worker) = self.speech.as_mut() {
            worker.stop()?;
        }
        if let Some(worker) = self.llm.as_mut() {
            worker.stop()?;
        }
        let status = NativeRuntimeStatus {
            llm: self.llm.as_ref().map(WorkerSupervisor::status),
            speech: self.speech.as_ref().map(WorkerSupervisor::status),
            kokoro: self.kokoro.as_ref().map(WorkerSupervisor::status),
            profile_id: self.profile.id.clone(),
            tts_backend: self.vram_admission.backend,
            vram_admission: self.vram_admission.clone(),
        };
        self.llm = None;
        self.speech = None;
        self.kokoro = None;
        Ok(status)
    }

    fn build_llm(&self) -> Result<WorkerSupervisor, SupervisorError> {
        self.language_worker(
            &self.models.qwen,
            None,
            self.profile.llm.context_size,
            self.profile.llm.parallel,
        )
    }

    /// The worker shipped beside the app. Linux and macOS also accept one installed on PATH.
    pub(crate) fn worker(&self, folder: &str, name: &str) -> Result<PathBuf, SupervisorError> {
        let bundled = self
            .root
            .join("runtime")
            .join(folder)
            .join(format!("{name}{EXE_SUFFIX}"));
        if cfg!(windows) || bundled.is_file() {
            return Ok(bundled);
        }
        crate::desktop::programs::executable(name).ok_or_else(|| {
            let setup = if folder == "llm" { SETUP } else { VOICE_SETUP };
            SupervisorError::InvalidSpec(format!("{name} is not installed. Run {setup}."))
        })
    }

    pub(crate) fn vision_files(cache: &Path) -> Result<[PathBuf; 2], SupervisorError> {
        let files = [
            cache.join("Qwen3VL-2B-Instruct-Q4_K_M.gguf"),
            cache.join("mmproj-Qwen3VL-2B-Instruct-Q8_0.gguf"),
        ];
        if files.iter().all(|file| file.is_file()) {
            Ok(files)
        } else {
            Err(SupervisorError::InvalidSpec(format!(
                "Vision files missing. Run {SETUP}."
            )))
        }
    }

    pub(crate) fn desktop_vision(&self, cache: &Path) -> Result<WorkerSupervisor, SupervisorError> {
        let [model, projector] = Self::vision_files(cache)?;
        self.language_worker(&model, Some(&projector), 8192, 1)
    }

    pub(crate) fn desktop_voice(
        &mut self,
        asr: PathBuf,
        kokoro: PathBuf,
    ) -> Result<(), SupervisorError> {
        if self.llm.is_some() {
            return Err(SupervisorError::InvalidSpec(
                "Stop the conversation services first.".into(),
            ));
        }
        if self.speech.is_some() && self.kokoro.is_some() {
            return Ok(());
        }
        self.models.asr = asr;
        self.models.kokoro = kokoro;
        self.vram_admission =
            fallback_admission(&self.profile, "Desktop uses local Parakeet and Kokoro");
        let mut speech = self.build_speech()?;
        let mut kokoro = self.build_kokoro()?;
        speech.start()?;
        kokoro.start()?;
        self.speech = Some(speech);
        self.kokoro = Some(kokoro);
        Ok(())
    }

    fn language_worker(
        &self,
        model: &Path,
        projector: Option<&Path>,
        context: u32,
        slots: u32,
    ) -> Result<WorkerSupervisor, SupervisorError> {
        let executable = self.worker("llm", "llama-server")?;
        // The Windows build is made for one CUDA card. Elsewhere llama.cpp decides what fits:
        // Metal, CUDA, Vulkan or the processor alone.
        let (gpu_layers, flash_attention) = if cfg!(windows) {
            ("all", "on")
        } else {
            ("auto", "auto")
        };
        let context_size = context.to_string();
        let parallel = slots.to_string();
        let port = LLM_PORT.to_string();
        let mut arguments = os_arguments([
            "--model",
            path_text(model)?,
            "--ctx-size",
            &context_size,
            "--parallel",
            &parallel,
            "--gpu-layers",
            gpu_layers,
            "--flash-attn",
            flash_attention,
            "--reasoning",
            "off",
            "--host",
            "127.0.0.1",
            "--port",
            &port,
            "--no-webui",
            "--metrics",
        ]);
        if let Some(projector) = projector {
            arguments.extend(os_arguments([
                "--mmproj",
                path_text(projector)?,
                "--no-context-shift",
            ]));
        }
        WorkerSupervisor::new(
            WorkerSpec {
                id: "llm".to_owned(),
                working_directory: executable
                    .parent()
                    .ok_or_else(|| SupervisorError::InvalidSpec("invalid LLM path".to_owned()))?
                    .to_path_buf(),
                executable,
                arguments,
                environment: worker_environment(&self.root),
                endpoint_ip: IpAddr::V4(Ipv4Addr::LOCALHOST),
                endpoint_port: LLM_PORT,
            },
            Box::new(
                LoopbackHealthProbe::new(
                    SocketAddr::from((Ipv4Addr::LOCALHOST, LLM_PORT)),
                    "/health",
                    Duration::from_millis(200),
                )
                .map_err(SupervisorError::InvalidSpec)?,
            ),
            RestartPolicy::default(),
        )
    }

    fn build_speech(&self) -> Result<WorkerSupervisor, SupervisorError> {
        let executable = self.worker("asr", "nemo-speech")?;
        let asr = &self.models.asr;
        let tts = &self.models.magpie;
        let codec = &self.models.nanocodec;
        let tokenizer = &self.models.magpie_tokenizer;
        let port = SPEECH_PORT.to_string();
        let mut arguments = os_arguments([
            "serve",
            "--asr-model",
            path_text(asr)?,
            "--host",
            "127.0.0.1",
            "--port",
            &port,
            "--no-ui",
            "--read-timeout",
            "3600",
            "--write-timeout",
            "3600",
        ]);
        // Warm-up takes half a minute and more memory, and only the first sentence ever is faster.
        #[cfg(target_os = "linux")]
        arguments.extend(os_arguments([
            "--no-warmup",
            "--device",
            &speech_device(&executable)?.0,
        ]));
        if self.vram_admission.backend == PreferredTtsBackend::Magpie {
            arguments.extend(os_arguments([
                "--tts-model",
                path_text(tts)?,
                "--codec-model",
                path_text(codec)?,
                "--tokenizer-dir",
                path_text(tokenizer)?,
            ]));
        }
        WorkerSupervisor::new(
            WorkerSpec {
                id: "speech".to_owned(),
                working_directory: executable
                    .parent()
                    .ok_or_else(|| SupervisorError::InvalidSpec("invalid speech path".to_owned()))?
                    .to_path_buf(),
                executable,
                arguments,
                environment: worker_environment(&self.root),
                endpoint_ip: IpAddr::V4(Ipv4Addr::LOCALHOST),
                endpoint_port: SPEECH_PORT,
            },
            Box::new(
                LoopbackHealthProbe::new(
                    SocketAddr::from((Ipv4Addr::LOCALHOST, SPEECH_PORT)),
                    "/ready",
                    Duration::from_millis(200),
                )
                .map_err(SupervisorError::InvalidSpec)?,
            ),
            RestartPolicy::default(),
        )
    }

    fn build_kokoro(&self) -> Result<WorkerSupervisor, SupervisorError> {
        let executable = self.worker("tts", "kokoro-worker")?;
        let model_dir = &self.models.kokoro;
        let port = KOKORO_PORT.to_string();
        let arguments = os_arguments([
            "--model-dir",
            path_text(model_dir)?,
            "--host",
            "127.0.0.1",
            "--port",
            &port,
            "--threads",
            "4",
        ]);
        WorkerSupervisor::new(
            WorkerSpec {
                id: "kokoro".to_owned(),
                working_directory: executable
                    .parent()
                    .ok_or_else(|| SupervisorError::InvalidSpec("invalid Kokoro path".to_owned()))?
                    .to_path_buf(),
                executable,
                arguments,
                environment: Vec::new(),
                endpoint_ip: IpAddr::V4(Ipv4Addr::LOCALHOST),
                endpoint_port: KOKORO_PORT,
            },
            Box::new(
                LoopbackHealthProbe::new(
                    SocketAddr::from((Ipv4Addr::LOCALHOST, KOKORO_PORT)),
                    "/ready",
                    Duration::from_millis(200),
                )
                .map_err(SupervisorError::InvalidSpec)?,
            ),
            RestartPolicy::default(),
        )
    }
}

fn default_model_paths(root: &Path, profile: &RuntimeProfile) -> NativeModelPaths {
    NativeModelPaths {
        qwen: root.join(&profile.llm.model.legacy_path),
        asr: root.join(&profile.asr.legacy_path),
        magpie: root.join(&profile.tts.model.legacy_path),
        nanocodec: root.join(&profile.codec.legacy_path),
        magpie_tokenizer: root.join(&profile.tts.tokenizer_legacy_path),
        kokoro: root.join(&profile.fallback_tts.legacy_path),
    }
}

pub fn available_runtime_profiles() -> Vec<RuntimeProfileOption> {
    runtime_profiles()
        .profiles
        .into_iter()
        .map(|profile| RuntimeProfileOption {
            id: profile.id,
            display_name: profile.display_name,
        })
        .collect()
}

fn default_runtime_profile() -> RuntimeProfile {
    let profiles = runtime_profiles();
    let default_profile = profiles.default_profile.clone();
    profiles
        .profiles
        .into_iter()
        .find(|profile| profile.id == default_profile)
        .expect("default runtime profile must exist")
}

fn named_runtime_profile(profile_id: &str) -> Result<RuntimeProfile, SupervisorError> {
    runtime_profiles()
        .profiles
        .into_iter()
        .find(|profile| profile.id == profile_id)
        .ok_or_else(|| {
            SupervisorError::InvalidSpec(format!("unknown runtime profile: {profile_id}"))
        })
}

fn runtime_profiles() -> RuntimeProfiles {
    let profiles: RuntimeProfiles =
        serde_json::from_str(include_str!("../../../config/runtime-profiles.json"))
            .expect("embedded runtime profile JSON must be valid");
    assert_eq!(
        profiles.schema_version, 1,
        "unsupported runtime profile schema"
    );
    profiles
}

#[derive(Clone, Copy, Debug)]
struct GpuMemory {
    total_mib: u64,
    used_mib: u64,
}

fn admit_vram(profile: &RuntimeProfile) -> VramAdmission {
    admission_for(profile, query_vram_mib())
}

fn admission_for(profile: &RuntimeProfile, memory: Option<GpuMemory>) -> VramAdmission {
    let Some(memory) = memory else {
        return fallback_admission(
            profile,
            "NVIDIA memory usage could not be measured, so GPU TTS was disabled",
        );
    };
    let limit_mib = memory
        .total_mib
        .saturating_sub(profile.reserve_gpu_memory_mi_b);
    let projected_warmed_mib = memory
        .used_mib
        .saturating_add(profile.measured_worker_memory_mi_b.with_preferred_tts);
    if memory.total_mib >= profile.minimum_gpu_memory_mi_b && projected_warmed_mib <= limit_mib {
        VramAdmission {
            startup_admitted: true,
            profile_id: profile.id.clone(),
            total_mib: Some(memory.total_mib),
            current_used_mib: Some(memory.used_mib),
            projected_warmed_mib: Some(projected_warmed_mib),
            limit_mib,
            reserve_mib: profile.reserve_gpu_memory_mi_b,
            backend: PreferredTtsBackend::Magpie,
            reason: format!(
                "{} leaves the configured GPU reserve available",
                profile.display_name
            ),
        }
    } else {
        let projected_warmed_mib = memory
            .used_mib
            .saturating_add(profile.measured_worker_memory_mi_b.with_fallback_tts);
        let startup_admitted = memory.total_mib >= profile.minimum_gpu_memory_mi_b
            && projected_warmed_mib <= limit_mib;
        VramAdmission {
            startup_admitted,
            profile_id: profile.id.clone(),
            total_mib: Some(memory.total_mib),
            current_used_mib: Some(memory.used_mib),
            projected_warmed_mib: Some(projected_warmed_mib),
            limit_mib,
            reserve_mib: profile.reserve_gpu_memory_mi_b,
            backend: PreferredTtsBackend::Kokoro,
            reason: if startup_admitted {
                "GPU TTS does not fit with the configured reserve, so CPU TTS was selected"
                    .to_owned()
            } else if memory.total_mib < profile.minimum_gpu_memory_mi_b {
                format!(
                    "the GPU has {} MiB, below the profile minimum of {} MiB",
                    memory.total_mib, profile.minimum_gpu_memory_mi_b
                )
            } else {
                format!(
                    "the fallback would use {projected_warmed_mib} MiB, above the {limit_mib} MiB admission limit"
                )
            },
        }
    }
}

fn fallback_admission(profile: &RuntimeProfile, reason: &str) -> VramAdmission {
    VramAdmission {
        startup_admitted: false,
        profile_id: profile.id.clone(),
        total_mib: None,
        current_used_mib: None,
        projected_warmed_mib: None,
        limit_mib: profile
            .minimum_gpu_memory_mi_b
            .saturating_sub(profile.reserve_gpu_memory_mi_b),
        reserve_mib: profile.reserve_gpu_memory_mi_b,
        backend: PreferredTtsBackend::Kokoro,
        reason: reason.to_owned(),
    }
}

fn query_vram_mib() -> Option<GpuMemory> {
    let mut command = Command::new("nvidia-smi");
    command.args([
        "--query-gpu=memory.total,memory.used",
        "--format=csv,noheader,nounits",
        "--id=0",
    ]);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000);
    }
    let output = command.output().ok()?;
    if !output.status.success() {
        return None;
    }
    let line = String::from_utf8(output.stdout).ok()?;
    let mut values = line.lines().next()?.split(',').map(str::trim);
    Some(GpuMemory {
        total_mib: values.next()?.parse().ok()?,
        used_mib: values.next()?.parse().ok()?,
    })
}

fn path_text(path: &Path) -> Result<&str, SupervisorError> {
    path.to_str().ok_or_else(|| {
        SupervisorError::InvalidSpec(format!(
            "runtime path is not valid UTF-8: {}",
            path.display()
        ))
    })
}

fn os_arguments<'a>(arguments: impl IntoIterator<Item = &'a str>) -> Vec<OsString> {
    arguments.into_iter().map(OsString::from).collect()
}

/// Left to itself nemo-speech takes the first graphics device, often the slow one inside the
/// processor. Returns the device to use and whether it is a separate graphics card.
#[cfg(target_os = "linux")]
pub(crate) fn speech_device(executable: &Path) -> Result<(String, bool), SupervisorError> {
    let mut command = Command::new(executable);
    let report = crate::desktop::programs::as_user(&mut command)
        .args(["--json", "doctor"])
        .output()?;
    pick_device(&report.stdout).ok_or_else(|| {
        SupervisorError::InvalidSpec(
            "Live speech needs a graphics card with a Vulkan driver. The processor alone cannot keep up.".into(),
        )
    })
}

#[cfg(target_os = "linux")]
fn pick_device(report: &[u8]) -> Option<(String, bool)> {
    let report: serde_json::Value = serde_json::from_slice(report).ok()?;
    let devices = report["devices"].as_array()?;
    ["gpu", "integrated-gpu"].iter().find_map(|kind| {
        let device = devices.iter().find(|device| device["type"] == *kind)?;
        // Listed as "Vulkan1", expected as "vulkan:1".
        let name = device["name"].as_str()?.to_lowercase();
        let split = name.find(|c: char| c.is_ascii_digit())?;
        let (backend, number) = name.split_at(split);
        Some((format!("{backend}:{number}"), *kind == "gpu"))
    })
}

fn worker_environment(root: &Path) -> Vec<(OsString, OsString)> {
    #[cfg(not(windows))]
    if let Some(bundle) = std::env::var_os("APPDIR") {
        // The workers bring their own libraries. Those of an AppImage would replace them.
        let variables = std::env::vars_os().filter(|(name, _)| name == "LD_LIBRARY_PATH");
        return crate::desktop::programs::bundled(variables, Path::new(&bundle))
            .into_iter()
            .map(|(name, rest)| (name, rest.unwrap_or_default()))
            .collect();
    }
    if cfg!(not(windows)) {
        return Vec::new();
    }
    let cuda = root.join("runtime/cuda-13.3");
    let mut path = cuda.into_os_string();
    if let Some(existing) = std::env::var_os("PATH") {
        path.push(";");
        path.push(existing);
    }
    vec![(OsString::from("PATH"), path)]
}

#[cfg(test)]
mod tests {
    use super::*;
    use fasttalk_pipeline::{
        AsrEvent, CancellationToken, ChatMessage, KokoroClient, LlmClient, LlmEvent, MagpieClient,
        RealtimeAsrClient, TtsEvent,
    };
    use fasttalk_runtime::WorkerState;
    use std::time::Instant;
    use tokio::sync::mpsc;

    #[test]
    #[cfg(target_os = "linux")]
    fn speech_prefers_a_separate_graphics_card() {
        let report = br#"{"devices":[{"name":"Vulkan0","type":"integrated-gpu"},{"name":"Vulkan1","type":"gpu"},{"name":"CPU","type":"cpu"}]}"#;
        assert_eq!(pick_device(report), Some(("vulkan:1".into(), true)));
        let report = br#"{"devices":[{"name":"CPU","type":"cpu"}]}"#;
        assert_eq!(pick_device(report), None);
    }

    #[test]
    fn named_profile_selects_the_requested_model_bindings() {
        let profile = named_runtime_profile("rtx3090-hauhau-q6-parakeet-32k").unwrap();
        assert_eq!(profile.llm.context_size, 32_768);
        assert_eq!(profile.llm.parallel, 1);
        assert_eq!(
            profile.llm.model.artifact,
            "Qwen3.5-9B-Uncensored-HauhauCS-Aggressive-Q6_K.gguf"
        );
        assert_eq!(
            profile.measured_worker_memory_mi_b.with_preferred_tts,
            10_405
        );
        assert_eq!(profile.measured_worker_memory_mi_b.with_fallback_tts, 9_468);
        assert_eq!(profile.asr.group_id, "parakeet-ctc");
        assert_eq!(default_runtime_profile().id, profile.id);
        assert!(named_runtime_profile("missing-profile").is_err());
    }

    #[test]
    fn qwythos_profile_is_selectable_without_changing_the_default() {
        let profile = named_runtime_profile("rtx3090-qwythos-q6-parakeet-32k").unwrap();
        assert_eq!(profile.llm.model.group_id, "qwythos");
        assert_eq!(profile.llm.context_size, 32_768);
        assert_eq!(
            profile.llm.model.artifact,
            "Qwythos-9B-Claude-Mythos-5-1M-Q6_K.gguf"
        );
        assert_eq!(
            profile.measured_worker_memory_mi_b.with_preferred_tts,
            10_342
        );
        assert_eq!(profile.measured_worker_memory_mi_b.with_fallback_tts, 9_481);
        assert_eq!(
            default_runtime_profile().id,
            "rtx3090-hauhau-q6-parakeet-32k"
        );

        let mut runtime = NativeRuntime::for_development_checkout();
        runtime.select_profile(&profile.id).unwrap();
        assert_eq!(runtime.profile().id, profile.id);
    }

    #[test]
    fn vram_policy_uses_cpu_tts_above_the_measured_limit() {
        let profile = default_runtime_profile();
        let limit = profile.minimum_gpu_memory_mi_b - profile.reserve_gpu_memory_mi_b;
        let exact = admission_for(
            &profile,
            Some(GpuMemory {
                total_mib: profile.minimum_gpu_memory_mi_b,
                used_mib: limit - profile.measured_worker_memory_mi_b.with_preferred_tts,
            }),
        );
        assert_eq!(exact.backend, PreferredTtsBackend::Magpie);
        assert!(exact.startup_admitted);
        assert_eq!(exact.projected_warmed_mib, Some(limit));

        let used_mib = limit - profile.measured_worker_memory_mi_b.with_preferred_tts + 1;
        let over = admission_for(
            &profile,
            Some(GpuMemory {
                total_mib: profile.minimum_gpu_memory_mi_b,
                used_mib,
            }),
        );
        assert_eq!(over.backend, PreferredTtsBackend::Kokoro);
        assert!(over.startup_admitted);
        assert_eq!(
            over.projected_warmed_mib,
            Some(used_mib + profile.measured_worker_memory_mi_b.with_fallback_tts)
        );
        let unmeasured = admission_for(&profile, None);
        assert_eq!(unmeasured.backend, PreferredTtsBackend::Kokoro);
        assert!(!unmeasured.startup_admitted);

        let undersized = admission_for(
            &profile,
            Some(GpuMemory {
                total_mib: profile.minimum_gpu_memory_mi_b - 1,
                used_mib: 0,
            }),
        );
        assert!(!undersized.startup_admitted);

        let fallback_over_limit = admission_for(
            &profile,
            Some(GpuMemory {
                total_mib: profile.minimum_gpu_memory_mi_b,
                used_mib: limit - profile.measured_worker_memory_mi_b.with_fallback_tts + 1,
            }),
        );
        assert!(!fallback_over_limit.startup_admitted);

        let larger_gpu = admission_for(
            &profile,
            Some(GpuMemory {
                total_mib: 32_768,
                used_mib: 3_000,
            }),
        );
        assert_eq!(
            larger_gpu.limit_mib,
            32_768 - profile.reserve_gpu_memory_mi_b
        );
    }

    #[test]
    #[ignore = "loads the pinned GPU models and requires the FastTalk hardware profile"]
    fn pinned_native_workers_reach_ready() {
        let mut runtime = NativeRuntime::for_development_checkout();
        let mut status = runtime.start().unwrap();
        let deadline = Instant::now() + Duration::from_secs(240);
        while Instant::now() < deadline {
            if status.llm.as_ref().map(|worker| &worker.state) == Some(&WorkerState::Ready)
                && status.speech.as_ref().map(|worker| &worker.state) == Some(&WorkerState::Ready)
                && status.kokoro.as_ref().map(|worker| &worker.state) == Some(&WorkerState::Ready)
            {
                runtime.stop().unwrap();
                return;
            }
            assert_ne!(
                status.llm.as_ref().map(|worker| &worker.state),
                Some(&WorkerState::Failed)
            );
            assert_ne!(
                status.speech.as_ref().map(|worker| &worker.state),
                Some(&WorkerState::Failed)
            );
            assert_ne!(
                status.kokoro.as_ref().map(|worker| &worker.state),
                Some(&WorkerState::Failed)
            );
            std::thread::sleep(Duration::from_secs(1));
            status = runtime.poll().unwrap();
        }
        panic!("native workers did not become ready before the 240 second deadline: {status:?}");
    }

    #[tokio::test]
    #[ignore = "loads pinned GPU models and exercises live loopback inference"]
    async fn live_pipeline_clients_stream_pinned_models() {
        let mut runtime = NativeRuntime::for_development_checkout();
        wait_until_ready(&mut runtime).await;

        let asr_started = Instant::now();
        let transcript = exercise_asr().await;
        let asr_ms = asr_started.elapsed().as_secs_f64() * 1_000.0;
        assert!(transcript.to_ascii_lowercase().contains("country"));

        let (_, _, llm_cold_first_delta_ms) =
            exercise_llm("Reply with one short sentence confirming that the model is ready.").await;
        let (answer, clauses, llm_warm_first_delta_ms) =
            exercise_llm("Reply with one short sentence about local speech software.").await;
        assert!(!answer.trim().is_empty());
        assert!(!clauses.is_empty());
        assert!(llm_warm_first_delta_ms <= 900.0);

        let tts = MagpieClient::new(SPEECH_BASE_URL).unwrap();
        let (tts_tx, mut tts_rx) = mpsc::channel(64);
        let tts_started = Instant::now();
        let tts_task = tokio::spawn(async move {
            tts.synthesize(
                "FastTalk streams this sentence while it is synthesized.",
                CancellationToken::new(),
                tts_tx,
            )
            .await
        });
        let mut first_pcm_ms = None;
        let mut pcm_samples = 0;
        while let Some(event) = tts_rx.recv().await {
            match event {
                TtsEvent::Pcm48KhzMono(samples) => {
                    first_pcm_ms
                        .get_or_insert_with(|| tts_started.elapsed().as_secs_f64() * 1_000.0);
                    pcm_samples += samples.len();
                }
                TtsEvent::Completed => break,
            }
        }
        tts_task.await.unwrap().unwrap();
        assert!(pcm_samples > 24_000);

        let kokoro = KokoroClient::new(KOKORO_BASE_URL).unwrap();
        let (kokoro_tx, mut kokoro_rx) = mpsc::channel(64);
        let kokoro_started = Instant::now();
        let kokoro_task = tokio::spawn(async move {
            kokoro
                .synthesize(
                    "FastTalk can move speech synthesis to the CPU when GPU memory is constrained.",
                    CancellationToken::new(),
                    kokoro_tx,
                )
                .await
        });
        let mut kokoro_first_pcm_ms = None;
        let mut kokoro_samples = 0;
        while let Some(event) = kokoro_rx.recv().await {
            match event {
                TtsEvent::Pcm48KhzMono(samples) => {
                    kokoro_first_pcm_ms
                        .get_or_insert_with(|| kokoro_started.elapsed().as_secs_f64() * 1_000.0);
                    kokoro_samples += samples.len();
                }
                TtsEvent::Completed => break,
            }
        }
        kokoro_task.await.unwrap().unwrap();
        assert!(kokoro_samples > 24_000);

        println!("asr_final_ms={asr_ms:.3}");
        println!("llm_cold_first_delta_ms={llm_cold_first_delta_ms:.3}");
        println!("llm_warm_first_delta_ms={llm_warm_first_delta_ms:.3}");
        println!("tts_first_pcm_ms={:.3}", first_pcm_ms.unwrap());
        println!("tts_pcm_48khz_samples={pcm_samples}");
        println!("kokoro_first_pcm_ms={:.3}", kokoro_first_pcm_ms.unwrap());
        println!("kokoro_pcm_48khz_samples={kokoro_samples}");
        runtime.stop().unwrap();
    }

    async fn wait_until_ready(runtime: &mut NativeRuntime) {
        let mut status = runtime.start().unwrap();
        let deadline = Instant::now() + Duration::from_secs(240);
        while Instant::now() < deadline {
            if status.llm.as_ref().map(|worker| &worker.state) == Some(&WorkerState::Ready)
                && status.speech.as_ref().map(|worker| &worker.state) == Some(&WorkerState::Ready)
                && status.kokoro.as_ref().map(|worker| &worker.state) == Some(&WorkerState::Ready)
            {
                return;
            }
            tokio::time::sleep(Duration::from_secs(1)).await;
            status = runtime.poll().unwrap();
        }
        panic!("native workers did not become ready: {status:?}");
    }

    #[tokio::test]
    #[ignore = "Starts real Parakeet and Kokoro workers and uses a recorded speech fixture"]
    async fn desktop_voice_loop() {
        let mut runtime = NativeRuntime::for_development_checkout();
        runtime
            .desktop_voice(runtime.models.asr.clone(), runtime.models.kokoro.clone())
            .unwrap();
        let until = Instant::now() + Duration::from_secs(60);
        loop {
            let status = runtime.poll().unwrap();
            let workers = [
                status.speech.as_ref().unwrap(),
                status.kokoro.as_ref().unwrap(),
            ];
            if workers.iter().all(|w| w.state == WorkerState::Ready) {
                break;
            }
            assert!(
                Instant::now() < until && workers.iter().all(|w| w.state != WorkerState::Failed),
                "{status:?}"
            );
            tokio::time::sleep(Duration::from_millis(500)).await;
        }
        assert!(exercise_asr().await.to_lowercase().contains("country"));
        let (tx, mut rx) = mpsc::channel(128);
        let join = tokio::spawn(async move {
            KokoroClient::new(KOKORO_BASE_URL)
                .unwrap()
                .synthesize(
                    "The selected window is ready.",
                    CancellationToken::new(),
                    tx,
                )
                .await
                .unwrap()
        });
        let mut n = 0;
        while let Some(event) = rx.recv().await {
            if let TtsEvent::Pcm48KhzMono(audio) = event {
                n += audio.len()
            }
        }
        join.await.unwrap();
        assert!(n > 12000);
    }

    async fn exercise_asr() -> String {
        let wav = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../.cache/sources/nemo-speech.cpp/test_files/asr/wav/test/jfk.wav");
        let mut reader = hound::WavReader::open(wav).unwrap();
        assert_eq!(reader.spec().sample_rate, 16_000);
        assert_eq!(reader.spec().channels, 1);
        let samples = reader
            .samples::<i16>()
            .map(|sample| sample.unwrap() as f32 / 32768.0)
            .collect::<Vec<_>>();
        let client = RealtimeAsrClient::new(SPEECH_REALTIME_URL).unwrap();
        let (mut sender, mut receiver) = client.connect().await.unwrap();
        let receive_task = tokio::spawn(async move {
            let mut final_transcript = None;
            while let Some(event) = receiver.next_event().await {
                match event.unwrap() {
                    AsrEvent::Final(transcript) => final_transcript = Some(transcript),
                    AsrEvent::Committed => return final_transcript.unwrap_or_default(),
                    _ => {}
                }
            }
            final_transcript.unwrap_or_default()
        });
        for chunk in samples.chunks(1_600) {
            sender.send_f32(chunk).await.unwrap();
        }
        sender.commit().await.unwrap();
        let transcript = tokio::time::timeout(Duration::from_secs(30), receive_task)
            .await
            .unwrap()
            .unwrap();
        sender.close().await.unwrap();
        transcript
    }

    async fn exercise_llm(prompt: &str) -> (String, Vec<String>, f64) {
        let llm = LlmClient::new(LLM_BASE_URL).unwrap();
        let (events, mut receiver) = mpsc::channel(64);
        let started = Instant::now();
        let prompt = prompt.to_owned();
        let task = tokio::spawn(async move {
            llm.stream_reply(
                vec![ChatMessage {
                    role: "user".to_owned(),
                    content: prompt,
                }],
                CancellationToken::new(),
                events,
            )
            .await
        });
        let mut first_delta_ms = None;
        let mut clauses = Vec::new();
        while let Some(event) = receiver.recv().await {
            match event {
                LlmEvent::Delta(_) => {
                    first_delta_ms.get_or_insert_with(|| started.elapsed().as_secs_f64() * 1_000.0);
                }
                LlmEvent::Clause(clause) => clauses.push(clause),
                LlmEvent::Completed(_) => break,
            }
        }
        let answer = task.await.unwrap().unwrap();
        (answer, clauses, first_delta_ms.unwrap())
    }
}
