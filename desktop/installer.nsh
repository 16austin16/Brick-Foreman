; The usual check closes running copies by force, which would stop agents in the middle of their work. This one only waits, or asks.
!macro customCheckAppRunning
  StrCpy $R1 0
  ${Do}
    ${IfNot} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
      ${ExitDo}
    ${EndIf}
    ClearErrors
    FileOpen $R0 "$INSTDIR\${APP_EXECUTABLE_FILENAME}" a
    ${IfNot} ${Errors}
      FileClose $R0
      ${ExitDo}
    ${EndIf}
    IntOp $R1 $R1 + 1
    ${If} $R1 > 40
      ${If} ${Silent}
        Quit
      ${EndIf}
      MessageBox MB_RETRYCANCEL|MB_ICONINFORMATION "${PRODUCT_NAME} is open. Close it, then choose Retry." IDRETRY +2
      Quit
    ${EndIf}
    ${If} $R1 > 40
      StrCpy $R1 36
    ${EndIf}
    Sleep 500
  ${Loop}
!macroend
