; Tatbikati Reader — NSIS installer hooks.
; Tauri's fileAssociations registers the "TatbikatiReader.Document" ProgID (but not the
; .pdf\OpenWithProgids list entry, added below for the "Open with" menu). These hooks also register
; Tatbikati Reader as a *default-app candidate*, so it is listed in Settings › Apps › Default apps and in the
; "How do you want to open this file?" picker. Windows never lets an app take the default
; silently; the user confirms it in Settings (the app links there).
; SHCTX = HKCU for the per-user install (installMode currentUser), HKLM for per-machine.

!macro NSIS_HOOK_POSTINSTALL
  WriteRegStr SHCTX "Software\TatbikatiReader\Capabilities" "ApplicationName" "Tatbikati Reader"
  WriteRegStr SHCTX "Software\TatbikatiReader\Capabilities" "ApplicationDescription" "Open, annotate, sign, fill and organise PDF files."
  WriteRegStr SHCTX "Software\TatbikatiReader\Capabilities" "ApplicationIcon" "$INSTDIR\${MAINBINARYNAME}.exe,0"
  WriteRegStr SHCTX "Software\TatbikatiReader\Capabilities\FileAssociations" ".pdf" "TatbikatiReader.Document"
  WriteRegStr SHCTX "Software\RegisteredApplications" "Tatbikati Reader" "Software\TatbikatiReader\Capabilities"

  ; "Open with" list: Tauri's APP_ASSOCIATE creates the ProgID but not this list entry
  WriteRegStr SHCTX "Software\Classes\.pdf\OpenWithProgids" "TatbikatiReader.Document" ""

  ; "Open with" list entry keyed by the executable, with a friendly name
  WriteRegStr SHCTX "Software\Classes\Applications\${MAINBINARYNAME}.exe" "FriendlyAppName" "Tatbikati Reader"
  WriteRegStr SHCTX "Software\Classes\Applications\${MAINBINARYNAME}.exe\SupportedTypes" ".pdf" ""
  WriteRegStr SHCTX "Software\Classes\Applications\${MAINBINARYNAME}.exe\shell\open\command" "" '"$INSTDIR\${MAINBINARYNAME}.exe" "%1"'

  ; tell Explorer associations changed (SHCNE_ASSOCCHANGED)
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  DeleteRegValue SHCTX "Software\RegisteredApplications" "Tatbikati Reader"
  DeleteRegValue SHCTX "Software\Classes\.pdf\OpenWithProgids" "TatbikatiReader.Document"
  DeleteRegKey SHCTX "Software\TatbikatiReader"
  DeleteRegKey SHCTX "Software\Classes\Applications\${MAINBINARYNAME}.exe"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend
