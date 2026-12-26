# Building Sloppy Export EXplorer (SEEX) as a Native Desktop App (Tauri v2)

Sloppy Export EXplorer (SEEX) is configured with **Tauri v2**, which wraps the compiled web app in the OS's native webview (WebView2 on Windows, WKWebView on macOS) instead of bundling Chromium—keeping installers around **5–10 MB** with minimal RAM usage.

## Option 1: Build `.exe` & `.dmg` Automatically on GitHub (No Local Rust Setup)

1. Export this project to GitHub.
2. Open your repository on GitHub and click the **Actions** tab.
3. Select **Build Desktop App (Windows .exe & macOS .dmg)** on the left.
4. Click **Run workflow** -> **Run workflow**.
5. Once complete (about 4–6 minutes), download your installers from the **Artifacts** section at the bottom of the workflow run:
   - **Windows**: `.exe` installer (NSIS), `.msi`, and standalone `seex.exe`
   - **macOS**: `.dmg` disk image (Apple Silicon)

## Option 2: Build Locally on Your Computer

### Prerequisites
- [Node.js 20+](https://nodejs.org/)
- [Rust toolchain](https://rustup.rs/)
- Platform prerequisites for [Tauri v2](https://v2.tauri.app/start/prerequisites/) (Xcode Command Line Tools on macOS; Visual Studio C++ Build Tools on Windows)

### Commands
```bash
npm install
npm run desktop:build
```

Your native installers will be generated inside:
- **Windows**: `src-tauri/target/release/bundle/nsis/` (`.exe`) and `src-tauri/target/release/bundle/msi/` (`.msi`)
- **macOS**: `src-tauri/target/release/bundle/dmg/` (`.dmg`)
