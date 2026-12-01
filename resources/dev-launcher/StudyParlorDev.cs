using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("学者夜话开发启动器")]
[assembly: AssemblyProduct("学者夜话（开发）")]
[assembly: AssemblyVersion("1.0.0.0")]

internal static class StudyParlorDevLauncher
{
    private static string ProjectDir = "";
    private static string NpmPath = "";
    private static string ElectronPath = "";
    private const string MutexName = @"Local\StudyParlorDevNativeLauncher";
    private static readonly string LauncherDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), ".studyparlor", "dev-launcher");
    private static readonly string WrapperPath = Path.Combine(LauncherDir, "electron-entry.cjs");
    private static readonly string ConfigPath = Path.Combine(LauncherDir, "launcher.ini");
    private static readonly string AppId = Application.ExecutablePath;

    [DllImport("shell32.dll")]
    private static extern int SetCurrentProcessExplicitAppUserModelID(string appId);

    [DllImport("user32.dll")]
    private static extern bool ShowWindowAsync(IntPtr hWnd, int command);

    [DllImport("user32.dll")]
    private static extern bool SetForegroundWindow(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll")]
    private static extern bool BringWindowToTop(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint processId);

    [DllImport("user32.dll")]
    private static extern bool AttachThreadInput(uint fromThread, uint toThread, bool attach);

    [DllImport("kernel32.dll")]
    private static extern uint GetCurrentThreadId();

    [STAThread]
    private static int Main()
    {
        try
        {
            ReadConfig();
            Marshal.ThrowExceptionForHR(SetCurrentProcessExplicitAppUserModelID(AppId));
            for (int attempt = 0; attempt < 2; attempt++)
            {
                bool createdNew;
                using (var mutex = new Mutex(true, MutexName, out createdNew))
                {
                    if (createdNew)
                    {
                        try
                        {
                            return RunDevServer();
                        }
                        finally
                        {
                            mutex.ReleaseMutex();
                        }
                    }
                }

                if (attempt == 0)
                {
                    if (WaitForExistingWindow(10000)) return 0;
                    StopStaleLaunchers();
                    Thread.Sleep(1000);
                }
            }

            throw new InvalidOperationException("已有启动器正在运行，请稍后重试。");
        }
        catch (Exception ex)
        {
            MessageBox.Show(ex.Message, "学者夜话（开发）", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }

    private static void ReadConfig()
    {
        if (!File.Exists(ConfigPath))
            throw new InvalidOperationException("桌面启动器尚未配置。请在项目根目录运行：node .agents/skills/desktop-dev-launcher/scripts/install.cjs");

        string projectDir = null;
        string npmPath = null;
        foreach (string rawLine in File.ReadAllLines(ConfigPath))
        {
            string line = rawLine.Trim();
            if (line.StartsWith("ProjectDir=", StringComparison.OrdinalIgnoreCase))
                projectDir = line.Substring("ProjectDir=".Length).Trim();
            else if (line.StartsWith("NpmPath=", StringComparison.OrdinalIgnoreCase))
                npmPath = line.Substring("NpmPath=".Length).Trim();
        }

        if (string.IsNullOrWhiteSpace(projectDir) || string.IsNullOrWhiteSpace(npmPath))
            throw new InvalidOperationException("启动器配置不完整，请重新运行 desktop-dev-launcher 安装脚本。");

        ProjectDir = Path.GetFullPath(projectDir);
        NpmPath = Path.GetFullPath(npmPath);
        ElectronPath = Path.Combine(ProjectDir, "node_modules", "electron", "dist", "electron.exe");
    }
    private static int RunDevServer()
    {
        Directory.CreateDirectory(LauncherDir);
        string logPath = Path.Combine(LauncherDir, "dev-launcher-" + DateTime.Now.ToString("yyyyMMdd-HHmmss-fff") + ".log");

        try
        {
            if (!File.Exists(Path.Combine(ProjectDir, "package.json")))
                throw new FileNotFoundException("找不到项目目录：" + ProjectDir);
            if (!File.Exists(NpmPath))
                throw new FileNotFoundException("找不到 npm：" + NpmPath);

            WriteElectronWrapper();

            using (var writer = new StreamWriter(new FileStream(logPath, FileMode.Create, FileAccess.Write, FileShare.Read), new UTF8Encoding(true)))
            {
                writer.WriteLine("===== 学者夜话开发环境启动 " + DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + " =====");
                writer.WriteLine("AppUserModelID: " + AppId);
                writer.Flush();

                var startInfo = new ProcessStartInfo
                {
                    FileName = Environment.GetEnvironmentVariable("ComSpec") ?? "cmd.exe",
                    Arguments = "/d /c \"\"" + NpmPath + "\" run dev\"",
                    WorkingDirectory = ProjectDir,
                    UseShellExecute = false,
                    CreateNoWindow = true,
                    RedirectStandardOutput = true,
                    RedirectStandardError = true,
                    StandardOutputEncoding = Encoding.UTF8,
                    StandardErrorEncoding = Encoding.UTF8
                };
                startInfo.EnvironmentVariables["ELECTRON_ENTRY"] = WrapperPath;
                startInfo.EnvironmentVariables["STUDY_PARLOR_APP_ID"] = AppId;

                using (var process = new Process { StartInfo = startInfo })
                {
                    var sync = new object();
                    DataReceivedEventHandler append = delegate(object sender, DataReceivedEventArgs args)
                    {
                        if (args.Data == null) return;
                        lock (sync)
                        {
                            writer.WriteLine(args.Data);
                            writer.Flush();
                        }
                    };
                    process.OutputDataReceived += append;
                    process.ErrorDataReceived += append;

                    if (!process.Start())
                        throw new InvalidOperationException("无法启动 npm run dev");

                    process.BeginOutputReadLine();
                    process.BeginErrorReadLine();
                    process.WaitForExit();

                    if (process.ExitCode != 0)
                        throw new InvalidOperationException("npm run dev 已退出，退出码：" + process.ExitCode + "\r\n\r\n详细日志：" + logPath);
                }
            }
            return 0;
        }
        catch (Exception ex)
        {
            try { File.AppendAllText(logPath, "\r\n[启动失败] " + ex.Message + "\r\n", Encoding.UTF8); } catch { }
            MessageBox.Show(ex.Message + "\r\n\r\n详细日志：" + logPath, "学者夜话（开发）", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }

    private static void WriteElectronWrapper()
    {
        string project = ProjectDir.Replace("\\", "/");
        string content = @"const { app } = require('electron')

app.setAppPath('PROJECT_PATH')
if (process.env.STUDY_PARLOR_APP_ID) {
  app.setAppUserModelId(process.env.STUDY_PARLOR_APP_ID)
}
require('PROJECT_PATH/out/main/index.js')
".Replace("PROJECT_PATH", project);
        File.WriteAllText(WrapperPath, content, new UTF8Encoding(true));
    }

    private static bool WaitForExistingWindow(int timeoutMs)
    {
        var watch = Stopwatch.StartNew();
        while (watch.ElapsedMilliseconds < timeoutMs)
        {
            if (FocusExistingWindow()) return true;
            Thread.Sleep(500);
        }
        return false;
    }

    private static bool FocusExistingWindow()
    {
        foreach (var process in Process.GetProcessesByName("electron"))
        {
            try
            {
                if (process.MainWindowHandle == IntPtr.Zero || process.MainWindowTitle != "学者夜话") continue;
                if (!string.Equals(process.MainModule.FileName, ElectronPath, StringComparison.OrdinalIgnoreCase)) continue;
                IntPtr foreground = GetForegroundWindow();
                uint foregroundPid;
                uint foregroundThread = GetWindowThreadProcessId(foreground, out foregroundPid);
                uint currentThread = GetCurrentThreadId();
                bool attached = false;
                try
                {
                    if (foregroundThread != currentThread)
                        attached = AttachThreadInput(currentThread, foregroundThread, true);
                    ShowWindowAsync(process.MainWindowHandle, 9);
                    BringWindowToTop(process.MainWindowHandle);
                    SetForegroundWindow(process.MainWindowHandle);
                    return true;
                }
                finally
                {
                    if (attached) AttachThreadInput(currentThread, foregroundThread, false);
                }
            }
            catch { }
            finally { process.Dispose(); }
        }
        return false;
    }

    private static void StopStaleLaunchers()
    {
        int currentPid = Process.GetCurrentProcess().Id;
        string currentPath = Application.ExecutablePath;
        foreach (var process in Process.GetProcessesByName(Process.GetCurrentProcess().ProcessName))
        {
            try
            {
                if (process.Id == currentPid) continue;
                if (!string.Equals(process.MainModule.FileName, currentPath, StringComparison.OrdinalIgnoreCase)) continue;
                process.Kill();
            }
            catch { }
            finally { process.Dispose(); }
        }
    }
}