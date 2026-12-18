!include "StrFunc.nsh"
${StrStr}

; /UPDATE skips uninstall. Remove only the verified v0.1.32 helper, never a linked folder.
!macro NSIS_HOOK_POSTINSTALL
  Push $0
  Push $1
  System::Call 'kernel32::GetFileAttributesW(w "$INSTDIR\ocu") i.r0'
  IntOp $0 $0 & 0x410
  ${If} $0 = 0x10
  ${AndIf} ${FileExists} "$INSTDIR\ocu\open-computer-use.exe"
    nsExec::ExecToStack '"$SYSDIR\certutil.exe" -hashfile "$INSTDIR\ocu\open-computer-use.exe" SHA256'
    Pop $0
    Pop $1
    ${If} $0 == 0
      ${StrStr} $0 $1 "$\r$\n76a8a23371dd23c3c572233e1c7594c7e543d02aa219090afa3e9322eebaf3f9$\r$\n"
      ${If} $0 != ""
        Delete "$INSTDIR\ocu\open-computer-use.exe"
        RMDir "$INSTDIR\ocu"
      ${EndIf}
    ${EndIf}
  ${EndIf}
  Pop $1
  Pop $0
!macroend
