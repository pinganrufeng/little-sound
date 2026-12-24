; Extra steps for the installer (Tauri includes this file).
; The small update leaves out the models and FFmpeg: they stay in place while it runs with
; /UPDATE. Because its uninstaller doesn't know about them, removing the app is done here.
; Each folder is only touched when it holds our own file, never a folder of the user's.

!macro NSIS_HOOK_PREINSTALL
  ; no old engine files next to new ones
  ${If} ${FileExists} "$INSTDIR\engine\littlesound-engine.exe"
    nsExec::Exec 'taskkill /F /T /IM littlesound-engine.exe'
    Pop $0
    Sleep 500
    RMDir /r "$INSTDIR\engine"
    CreateDirectory "$INSTDIR\engine"
  ${EndIf}
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  ${If} $UpdateMode <> 1
    nsExec::Exec 'taskkill /F /T /IM littlesound-engine.exe'
    Pop $0
    Sleep 500
    ${If} ${FileExists} "$INSTDIR\models\pack.txt"
      RMDir /r "$INSTDIR\models"
    ${EndIf}
    ${If} ${FileExists} "$INSTDIR\ffmpeg\ffmpeg.exe"
      RMDir /r "$INSTDIR\ffmpeg"
    ${EndIf}
    ${If} ${FileExists} "$INSTDIR\engine\littlesound-engine.exe"
      RMDir /r "$INSTDIR\engine"
    ${EndIf}
  ${EndIf}
!macroend
