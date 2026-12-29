# Native Windows desktop application

The Windows client is a native WPF application. It does not open the browser dashboard. It starts the local Node operating engine, talks to its loopback API, and presents the operator state in native Windows controls.

## Runtime behaviour

- The packaged app contains the Node runtime and the Vidh server files.
- Persistent state is stored under `%LOCALAPPDATA%\Vishn\Vidh\data`.
- Runtime logs are stored under `%LOCALAPPDATA%\Vishn\Vidh\logs`.
- Closing the window hides it in the Windows system tray. Use the tray menu's **Exit** command to stop the engine.
- The engine runs only while Windows is running and the desktop process remains active. This is not a Windows service and cannot run while the computer is powered off.
- The app binds the API to `127.0.0.1`; it does not expose the operator to the network.

## Build

Requires the .NET 8 SDK and Node.js 20 or newer.

From the repository root:

```powershell
npm install
dotnet publish desktop/windows/Vidh.Desktop.csproj -c Release -r win-x64 --self-contained true
```

The automated Windows workflow builds a distributable package with the backend and Node runtime included. Download the `Vidh-Windows-Desktop` artifact from the successful GitHub Actions run.

## Current autonomy boundary

This desktop client makes the existing local operating loop usable as a desktop application. It does not yet autonomously discover customers, conduct live research, create source changes, train model weights, or promote self-modifications. Those require a separate evidence-driven improvement engine. The client does not grant the operator new permissions.
