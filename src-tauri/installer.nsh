; 标准安装继续使用 Tauri 的用户级安装流程。
; 显式 /PORTABLE /D=空目录 时，只在指定目录展开同一份应用，可与旧版本隔离运行。
!macro NSIS_HOOK_PREINSTALL
  ClearErrors
  ${GetOptions} $InstallerArgs "/PORTABLE" $0
  ${IfNot} ${Errors}
    ${If} $CmdLineInstallDir == ""
      SetErrorLevel 3
      Quit
    ${EndIf}
    FindFirst $1 $2 "$INSTDIR\*"
    ${While} $2 != ""
      ${If} $2 != "."
      ${AndIf} $2 != ".."
        FindClose $1
        SetErrorLevel 3
        Quit
      ${EndIf}
      FindNext $1 $2
    ${EndWhile}
    FindClose $1
    ClearErrors
    File "${MAINBINARYSRCPATH}"
    !if /FileExists "${TAURIDIR}\target\release\WebView2Loader.dll"
      File "${TAURIDIR}\target\release\WebView2Loader.dll"
    !endif
    SetOutPath "$INSTDIR\resources"
    File "${TAURIDIR}\resources\*.txt"
    SetOutPath "$INSTDIR\resources\hoi4"
    File "${TAURIDIR}\resources\hoi4\*"
    SetOutPath "$INSTDIR\resources\vic3"
    File "${TAURIDIR}\resources\vic3\*"
    FileOpen $0 "$INSTDIR\portable.ini" w
    FileWrite $0 "1.2.0"
    FileClose $0
    ${If} ${Errors}
      SetErrorLevel 4
    ${Else}
      SetErrorLevel 0
    ${EndIf}
    Quit
  ${EndIf}
  ClearErrors
!macroend
