; Windows installer for pore. Built in CI with: ISCC /DAppVersion=1.0.N desktop\installer\pore.iss
; Installs per user (no admin prompt) into %LOCALAPPDATA%\Programs\pore.
; Notes are never stored in the install folder: the app keeps them in
; %LOCALAPPDATA%\PoreNotes (WebView2 profile) and Documents\PoreVault (local copy),
; so updating or uninstalling does not touch them.

#ifndef AppVersion
  #define AppVersion "1.0.0"
#endif

[Setup]
AppId={{6D1B3C52-8F0E-4C7A-9B1E-5A2F7C0D9E41}
AppName=pore.
AppVersion={#AppVersion}
AppVerName=pore. {#AppVersion}
AppPublisher=pore.
DefaultDirName={localappdata}\Programs\pore
DefaultGroupName=pore.
DisableProgramGroupPage=yes
DisableDirPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
SourceDir=..\..
OutputDir=.
OutputBaseFilename=Pore-Setup
SetupIconFile=desktop\pore.ico
UninstallDisplayIcon={app}\Pore.exe
UninstallDisplayName=pore.
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
; StopPore in [Code] closes the running app before its files are replaced.
CloseApplications=no
RestartApplications=no

[Languages]
Name: "ptbr"; MessagesFile: "compiler:Languages\BrazilianPortuguese.isl"

[Tasks]
Name: "desktopicon"; Description: "Criar atalho na Área de Trabalho"; GroupDescription: "Atalhos:"

[Files]
Source: "Pore.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "dist\*"; DestDir: "{app}\dist"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "desktop\pore-server.mjs"; DestDir: "{app}\desktop"; Flags: ignoreversion
Source: "desktop\web-bridge.mjs"; DestDir: "{app}\desktop"; Flags: ignoreversion
Source: "desktop\google-auth.mjs"; DestDir: "{app}\desktop"; Flags: ignoreversion
Source: "desktop\lib\*.dll"; DestDir: "{app}\desktop\lib"; Flags: ignoreversion
Source: "node\node.exe"; DestDir: "{app}\node"; Flags: ignoreversion

[InstallDelete]
; Old build files whose names changed would otherwise pile up in dist.
Type: filesandordirs; Name: "{app}\dist"

[Icons]
Name: "{autoprograms}\pore."; Filename: "{app}\Pore.exe"; WorkingDir: "{app}"
Name: "{autodesktop}\pore."; Filename: "{app}\Pore.exe"; WorkingDir: "{app}"; Tasks: desktopicon

[Run]
Filename: "{app}\Pore.exe"; Description: "Abrir o pore."; WorkingDir: "{app}"; Flags: nowait postinstall skipifsilent

[Code]
// Closes this install's Pore.exe and the Node server it started, and only those: other
// node.exe processes on the PC are left alone. The tray app and its server do not answer
// the Restart Manager, so without this an update over the running app fails with its files
// in use. Notes are written 150 ms after the last keystroke, so nothing typed is lost.
// WMI, because Setup is 32-bit and Get-Process cannot read a 64-bit process's path from there.
procedure StopPore();
var
  ResultCode: Integer;
  AppDir: String;
begin
  AppDir := ExpandConstant('{app}');
  Exec(ExpandConstant('{sys}\taskkill.exe'), '/F /IM Pore.exe', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  Exec('powershell.exe',
    '-NoProfile -ExecutionPolicy Bypass -Command "Get-CimInstance Win32_Process | ' +
    'Where-Object { $_.Name -eq ''node.exe'' -and $_.ExecutablePath -like ''' + AppDir + '\node\*'' } | ' +
    'Invoke-CimMethod -MethodName Terminate | Out-Null"',
    '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  Sleep(1500);
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  StopPore();
  Result := '';
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
begin
  if CurUninstallStep = usUninstall then
    StopPore();
end;

function WebView2Installed(): Boolean;
var
  Version: String;
begin
  Result :=
    (RegQueryStringValue(HKLM, 'SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}', 'pv', Version) and (Version <> '') and (Version <> '0.0.0.0')) or
    (RegQueryStringValue(HKCU, 'Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}', 'pv', Version) and (Version <> '') and (Version <> '0.0.0.0'));
end;

function InitializeSetup(): Boolean;
begin
  Result := True;
  if not WebView2Installed() then
    MsgBox('O pore. precisa do Microsoft Edge WebView2 Runtime, que já vem no Windows 11 e na maioria dos Windows 10 atualizados.' + #13#10#13#10 +
      'Se o app abrir em branco, instale o WebView2 Runtime pelo site da Microsoft (developer.microsoft.com/microsoft-edge/webview2).',
      mbInformation, MB_OK);
end;
