Unicode true
RequestExecutionLevel user
Name "FastTalk Desktop"
OutFile "FastTalk-Setup.exe"
InstallDir "$LOCALAPPDATA\Programs\FastTalk Desktop"
ShowInstDetails show
Page instfiles
UninstPage uninstConfirm
UninstPage instfiles
!include "hooks.nsh"
Section "Desktop"
  SetShellVarContext current
  InitPluginsDir
  File /oname=$PLUGINSDIR\VerifyPayload.exe "VerifyPayload.exe"
  DetailPrint "Verifying and installing FastTalk, local models and native workers..."
  nsExec::ExecToLog '"$PLUGINSDIR\VerifyPayload.exe" "$EXEDIR\FastTalk.payload" "$INSTDIR" "$LOCALAPPDATA\com.fasttalk.app\.cache"'
  Pop $0
  StrCmp $0 0 installed
  MessageBox MB_ICONSTOP "Close FastTalk and check that FastTalk.payload is next to this installer. See the details for the error."
  Abort
installed:
  !insertmacro NSIS_HOOK_POSTINSTALL
  SetOutPath "$INSTDIR"
  CreateShortcut "$DESKTOP\FastTalk Desktop.lnk" "$INSTDIR\FastTalk.exe"
  CreateShortcut "$SMPROGRAMS\FastTalk Desktop.lnk" "$INSTDIR\FastTalk.exe"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\FastTalkDesktop" "DisplayName" "FastTalk Desktop"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\FastTalkDesktop" "DisplayIcon" "$INSTDIR\FastTalk.exe"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\FastTalkDesktop" "UninstallString" '"$INSTDIR\Uninstall.exe"'
SectionEnd
Section "Uninstall"
  SetShellVarContext current
  Delete "$DESKTOP\FastTalk Desktop.lnk"
  Delete "$SMPROGRAMS\FastTalk Desktop.lnk"
  ReadRegStr $0 HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "FastTalkDesktop"
  StrCmp $0 '"$INSTDIR\FastTalk.exe" --tray' 0 +2
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "FastTalkDesktop"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\FastTalkDesktop"
  !include "installed-files.nsh"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
  DetailPrint "Shared models and personal settings remain in local app data."
SectionEnd
