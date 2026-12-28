//! What a shared window looks like to the rest of the app, on every system.
use serde::Serialize;

#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct Target {
    pub id: String,
    pub title: String,
    pub app: String,
}

#[derive(Clone, Serialize)]
pub struct Line {
    pub text: String,
    pub rect: [f32; 4],
}

pub enum Selection {
    Window(Target),
    SelfFocused,
    Unavailable,
}

pub fn excluded(app: &str, title: &str) -> bool {
    let identity = format!("{app} {title}").to_lowercase();
    [
        "fasttalk-app.exe",
        "1password",
        "bitwarden",
        "keepass",
        "proton pass",
        "credentialui",
        "logonui",
        "windows security",
        "password",
        "lösenord",
        "inprivate",
        "incognito",
        "private browsing",
        "bankid",
        "lockapp.exe",
        "league of legends",
        "leagueclient",
        "valorant",
        "riot client",
    ]
    .iter()
    .any(|name| identity.contains(name))
        || cfg!(not(windows))
            && [
                "fasttalk-app",
                "keychainaccess",
                "keychain access",
                "securityagent",
                "loginwindow",
                "seahorse",
                "gcr-prompter",
                "pinentry",
                "polkit",
                "kwallet",
                "enpass",
                "dashlane",
                "lastpass",
            ]
            .iter()
            .any(|name| identity.contains(name))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn protected_apps_and_titles_are_excluded() {
        assert!(excluded("chrome.exe", "Sign in - Incognito"));
        assert!(excluded("KeePassXC.exe", "Vault"));
        assert!(excluded("App.exe", "Lösenord"));
        assert!(!excluded("notepad.exe", "Shopping list"));
        #[cfg(not(windows))]
        assert!(excluded("org.gnome.seahorse.Application", "Login"));
    }
}
