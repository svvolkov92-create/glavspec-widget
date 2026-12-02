; 4.23: Windows keeps the big desktop icons in its own icon cache, so after an update a shortcut could show the
; old icon at large sizes (zooming the desktop) while the taskbar already shows the new one. Refresh that cache.
!macro NSIS_HOOK_POSTINSTALL
  ; SHCNE_ASSOCCHANGED with SHCNF_FLUSH: Explorer reloads the icons it shows.
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0x1000, p 0, p 0)'
  ; Windows 10/11: rebuild the user's icon cache.
  IfFileExists "$SYSDIR\ie4uinit.exe" 0 +2
    ExecWait '"$SYSDIR\ie4uinit.exe" -show'
!macroend

; 4.33: the product has a new name (Pult.TANDEM in Russian letters; it was PultGlavspeca): the desktop shortcut, the installer, the entry
; in the list of installed apps and the program folder take the new name. An installation under the old name is removed quietly
; before the new one goes in, so there are not two copies and two shortcuts. The data stay where they always were
; (%APPDATA%\GlavspecWidget and the window's own data, by identifier); the old uninstaller without /DELETEAPPDATA
; does not touch them. Start with Windows is carried over to the new name.
; (ASCII only in this file: it is included into the installer script as is.)
!macro NSIS_HOOK_PREINSTALL
  Push $R0
  Push $R1
  Push $R2
  Push $R3
  ReadRegStr $R0 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\PultGlavspeca" "UninstallString"
  ${If} $R0 != ""
    ReadRegStr $R1 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\PultGlavspeca" "InstallLocation"
    StrCpy $R3 $R1 1
    ${If} $R3 == '"'
      StrCpy $R1 $R1 -1 1
    ${EndIf}
    ${If} $R1 == ""
      StrCpy $R1 "$LOCALAPPDATA\PultGlavspeca"
    ${EndIf}
    ReadRegStr $R2 HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "PultGlavspeca"
    DetailPrint "Removing the previous installation (PultGlavspeca), the data stay"
    ; _?= makes the uninstaller work in place and ExecWait really wait for it.
    ExecWait '$R0 /S _?=$R1'
    Delete "$R1\uninstall.exe"
    RMDir "$R1"
    ${If} $R2 != ""
      WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${PRODUCTNAME}" '"$INSTDIR\${MAINBINARYNAME}.exe"'
    ${EndIf}
  ${EndIf}
  Pop $R3
  Pop $R2
  Pop $R1
  Pop $R0
!macroend
