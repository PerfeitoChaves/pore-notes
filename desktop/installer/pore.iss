; Saved as UTF-8 with a BOM so Inno Setup reads the accents right.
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
; Looks: the pore. dot on the Welcome and Finished pages, and the app's own icon tile
; in the corner of the others (desktop/installer/art, made into BMPs by make-art.mjs).
; Dark mode follows Windows where this Inno Setup has it (6.6 and later).
#if Ver >= EncodeVer(6,6,0)
WizardStyle=modern dynamic
#else
WizardStyle=modern
#endif
WizardImageFile=desktop\installer\art-build\wizard-202.bmp,desktop\installer\art-build\wizard-336.bmp,desktop\installer\art-build\wizard-551.bmp
WizardSmallImageFile=desktop\installer\art-build\small-58.bmp,desktop\installer\art-build\small-97.bmp,desktop\installer\art-build\small-159.bmp
WizardImageStretch=yes
DisableWelcomePage=no
DisableReadyPage=yes
ShowLanguageDialog=no
VersionInfoVersion={#AppVersion}
VersionInfoProductName=pore.
VersionInfoDescription=Instalador do pore.
; StopPore in [Code] closes the running app before its files are replaced.
CloseApplications=no
RestartApplications=no

[Languages]
Name: "ptbr"; MessagesFile: "compiler:Languages\BrazilianPortuguese.isl"

[Messages]
WelcomeLabel1=Bem-vindo ao pore.
WelcomeLabel2=Notas, prompts e textos que ficam no seu PC e sincronizam com o seu Google Drive.%n%nVamos instalar o [name/ver]. Leva menos de um minuto e não pede senha de administrador.
FinishedHeadingLabel=Pronto!
FinishedLabelNoIcons=O pore. está instalado.%n%nEle fica na bandeja, ao lado do relógio: Ctrl+Alt+N abre uma nota rápida e Ctrl+Alt+V o histórico de cópias.
FinishedLabel=O pore. está instalado.%n%nEle fica na bandeja, ao lado do relógio: Ctrl+Alt+N abre uma nota rápida e Ctrl+Alt+V o histórico de cópias.
ClickFinish=Clique em Concluir para sair.

[Tasks]
Name: "desktopicon"; Description: "Criar atalho na Área de Trabalho"; GroupDescription: "Atalhos:"

[Files]
Source: "Pore.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "dist\*"; DestDir: "{app}\dist"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "desktop\pore-server.mjs"; DestDir: "{app}\desktop"; Flags: ignoreversion
Source: "desktop\web-bridge.mjs"; DestDir: "{app}\desktop"; Flags: ignoreversion
Source: "desktop\ai-bridge.mjs"; DestDir: "{app}\desktop"; Flags: ignoreversion
Source: "desktop\google-auth.mjs"; DestDir: "{app}\desktop"; Flags: ignoreversion
Source: "desktop\cofre.mjs"; DestDir: "{app}\desktop"; Flags: ignoreversion
Source: "desktop\copies.mjs"; DestDir: "{app}\desktop"; Flags: ignoreversion
; The app's registration at Google, when this build has it (desktop\google-client.mjs).
Source: "desktop\google-client.json"; DestDir: "{app}\desktop"; Flags: ignoreversion skipifsourcedoesntexist
Source: "desktop\neural-voice.mjs"; DestDir: "{app}\desktop"; Flags: ignoreversion
Source: "desktop\neural-worker.mjs"; DestDir: "{app}\desktop"; Flags: ignoreversion
Source: "node_modules\sherpa-onnx-node\*"; DestDir: "{app}\node_modules\sherpa-onnx-node"; Flags: ignoreversion recursesubdirs
Source: "node_modules\sherpa-onnx-win-x64\*"; DestDir: "{app}\node_modules\sherpa-onnx-win-x64"; Flags: ignoreversion recursesubdirs
Source: "desktop\lib\*.dll"; DestDir: "{app}\desktop\lib"; Flags: ignoreversion
Source: "node\node.exe"; DestDir: "{app}\node"; Flags: ignoreversion

[UninstallDelete]
; Voices the app downloaded: hundreds of megabytes that are nobody's notes.
Type: filesandordirs; Name: "{localappdata}\PoreNotes\voices"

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
function SetEnvironmentVariableW(lpName, lpValue: string): Boolean;
  external 'SetEnvironmentVariableW@kernel32.dll stdcall';

procedure StopPore();
var
  ResultCode: Integer;
  AppDir: String;
  PsExe: String;
begin
  AppDir := RemoveBackslashUnlessRoot(ExpandConstant('{app}'));
  Exec(ExpandConstant('{sys}\taskkill.exe'), '/F /IM Pore.exe', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  SetEnvironmentVariableW('PORE_STOP_APPDIR', AppDir);
  PsExe := ExpandConstant('{sys}\WindowsPowerShell\v1.0\powershell.exe');
  if not FileExists(PsExe) then PsExe := 'powershell.exe';
  Exec(PsExe,
    '-NoProfile -ExecutionPolicy Bypass -Command "$d = $env:PORE_STOP_APPDIR; ' +
    'if ($d) { $p = $d + ''\node\''; Get-CimInstance Win32_Process | ' +
    'Where-Object { $_.Name -eq ''node.exe'' -and $_.ExecutablePath -and ' +
    '$_.ExecutablePath.StartsWith($p, [System.StringComparison]::OrdinalIgnoreCase) } | ' +
    'Invoke-CimMethod -MethodName Terminate | Out-Null }"',
    '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  SetEnvironmentVariableW('PORE_STOP_APPDIR', '');
  Sleep(1500);
end;

const
  UninstallKey = 'Software\Microsoft\Windows\CurrentVersion\Uninstall\{6D1B3C52-8F0E-4C7A-9B1E-5A2F7C0D9E41}_is1';

var
  InstalledVersion: String;

// The version already on this PC, from the uninstall entry this same AppId wrote, or ''.
// The installer then updates in place (same folder, notes untouched) instead of
// presenting itself as a fresh install.
function GetInstalledVersion(): String;
begin
  Result := '';
  if not RegQueryStringValue(HKCU, UninstallKey, 'DisplayVersion', Result) then
    Result := '';
end;

function IsUpdate(): Boolean;
begin
  Result := InstalledVersion <> '';
end;

// Compares dotted versions number by number: -1, 0 or 1.
function CompareVersions(A, B: String): Integer;
var
  PA, PB, NA, NB: Integer;
begin
  Result := 0;
  while (Result = 0) and ((A <> '') or (B <> '')) do
  begin
    PA := Pos('.', A);
    PB := Pos('.', B);
    if PA = 0 then begin NA := StrToIntDef(A, 0); A := ''; end
    else begin NA := StrToIntDef(Copy(A, 1, PA - 1), 0); Delete(A, 1, PA); end;
    if PB = 0 then begin NB := StrToIntDef(B, 0); B := ''; end
    else begin NB := StrToIntDef(Copy(B, 1, PB - 1), 0); Delete(B, 1, PB); end;
    if NA < NB then Result := -1
    else if NA > NB then Result := 1;
  end;
end;

procedure InitializeWizard();
var
  Order: Integer;
begin
  if not IsUpdate() then Exit;
  Order := CompareVersions(InstalledVersion, '{#AppVersion}');
  if Order < 0 then
  begin
    WizardForm.Caption := 'Atualizar o pore.';
    WizardForm.WelcomeLabel1.Caption := 'Atualizar o pore.';
    WizardForm.WelcomeLabel2.Caption :=
      'O pore. ' + InstalledVersion + ' já está instalado neste PC. Este instalador atualiza para a versão {#AppVersion}.' + #13#10#13#10 +
      'Ele troca só os arquivos do app, na mesma pasta: suas notas, o Cofre, as cópias e a conexão com o Google Drive ficam como estão.' + #13#10#13#10 +
      'Se o pore. estiver aberto, ele é fechado para a troca dos arquivos; no fim, deixe marcado "Abrir o pore." para abri-lo de novo.';
  end
  else if Order = 0 then
  begin
    WizardForm.Caption := 'Reinstalar o pore.';
    WizardForm.WelcomeLabel1.Caption := 'O pore. {#AppVersion} já está instalado';
    WizardForm.WelcomeLabel2.Caption :=
      'Esta é a mesma versão que já está no PC. Continuar reinstala os arquivos do app, o que conserta uma instalação danificada.' + #13#10#13#10 +
      'Suas notas, o Cofre e a conexão com o Google Drive não são tocados.';
  end
  else
  begin
    WizardForm.Caption := 'Voltar para uma versão anterior do pore.';
    WizardForm.WelcomeLabel1.Caption := 'Este instalador é mais antigo';
    WizardForm.WelcomeLabel2.Caption :=
      'O PC tem o pore. ' + InstalledVersion + ' e este instalador é da versão {#AppVersion}, que é anterior.' + #13#10#13#10 +
      'Continuar volta o app para a versão {#AppVersion}. Suas notas ficam onde estão. Para voltar à versão mais nova, rode o instalador dela.';
  end;
end;

// On an update the shortcut question was answered at the first install, and Inno Setup
// keeps that answer: skip it and go straight from Welcome to installing.
function ShouldSkipPage(PageID: Integer): Boolean;
begin
  Result := IsUpdate() and (PageID = wpSelectTasks);
end;

procedure CurPageChanged(CurPageID: Integer);
begin
  if not IsUpdate() then Exit;
  if CurPageID = wpWelcome then
  begin
    if CompareVersions(InstalledVersion, '{#AppVersion}') < 0 then
      WizardForm.NextButton.Caption := 'Atualizar'
    else if CompareVersions(InstalledVersion, '{#AppVersion}') = 0 then
      WizardForm.NextButton.Caption := 'Reinstalar'
    else
      WizardForm.NextButton.Caption := 'Continuar';
  end
  else if (CurPageID = wpFinished) and (CompareVersions(InstalledVersion, '{#AppVersion}') < 0) then
  begin
    WizardForm.FinishedHeadingLabel.Caption := 'Pronto!';
    WizardForm.FinishedLabel.Caption :=
      'O pore. foi atualizado para a versão {#AppVersion}. Suas notas continuam onde estavam.';
  end;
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
  InstalledVersion := GetInstalledVersion();
  if not WebView2Installed() then
    MsgBox('O pore. precisa do Microsoft Edge WebView2 Runtime, que já vem no Windows 11 e na maioria dos Windows 10 atualizados.' + #13#10#13#10 +
      'Se o app abrir em branco, instale o WebView2 Runtime pelo site da Microsoft (developer.microsoft.com/microsoft-edge/webview2).',
      mbInformation, MB_OK);
end;
