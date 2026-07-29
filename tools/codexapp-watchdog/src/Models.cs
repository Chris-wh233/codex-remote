using System;
using System.IO;
using System.Runtime.Serialization;
using System.Runtime.Serialization.Json;

namespace CodexAppWatchdog
{
    [DataContract]
    internal sealed class AppSettings
    {
        [DataMember]
        public string NpxPath { get; set; }

        [DataMember]
        public int Port { get; set; }

        [DataMember]
        public int MonitorIntervalMinutes { get; set; }

        [DataMember]
        public bool UseTunnel { get; set; }

        [DataMember]
        public bool PublishToGitHub { get; set; }

        [DataMember]
        public string GitHubCliPath { get; set; }

        [DataMember]
        public string GitHubRepository { get; set; }

        [DataMember]
        public string GitHubBranch { get; set; }

        [DataMember]
        public string GitHubFilePath { get; set; }

        public static AppSettings CreateDefault()
        {
            return new AppSettings
            {
                NpxPath = ExecutableLocator.Find("npx.cmd", Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
                    "npm",
                    "npx.cmd")),
                Port = 5900,
                MonitorIntervalMinutes = 5,
                UseTunnel = true,
                PublishToGitHub = false,
                GitHubCliPath = ExecutableLocator.Find("gh.exe", string.Empty),
                GitHubRepository = string.Empty,
                GitHubBranch = "main",
                GitHubFilePath = "codexapp-tunnel.json"
            };
        }
    }

    internal static class SettingsStore
    {
        private static readonly string AppDirectory = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "CodexAppWatchdog");

        private static readonly string SettingsPath = Path.Combine(AppDirectory, "settings.json");

        public static AppSettings Load()
        {
            if (!File.Exists(SettingsPath))
            {
                return AppSettings.CreateDefault();
            }

            try
            {
                using (FileStream stream = File.OpenRead(SettingsPath))
                {
                    DataContractJsonSerializer serializer =
                        new DataContractJsonSerializer(typeof(AppSettings));
                    AppSettings settings = serializer.ReadObject(stream) as AppSettings;
                    return settings ?? AppSettings.CreateDefault();
                }
            }
            catch
            {
                return AppSettings.CreateDefault();
            }
        }

        public static void Save(AppSettings settings)
        {
            Directory.CreateDirectory(AppDirectory);
            string temporaryPath = SettingsPath + ".tmp";
            DataContractJsonSerializer serializer =
                new DataContractJsonSerializer(typeof(AppSettings));

            using (FileStream stream = File.Create(temporaryPath))
            {
                serializer.WriteObject(stream, settings);
            }

            if (File.Exists(SettingsPath))
            {
                File.Replace(temporaryPath, SettingsPath, null);
            }
            else
            {
                File.Move(temporaryPath, SettingsPath);
            }
        }
    }

    internal static class ExecutableLocator
    {
        public static string Find(string executableName, string fallback)
        {
            string path = Environment.GetEnvironmentVariable("PATH") ?? string.Empty;
            string[] directories = path.Split(Path.PathSeparator);
            foreach (string directory in directories)
            {
                if (string.IsNullOrWhiteSpace(directory))
                {
                    continue;
                }

                try
                {
                    string candidate = Path.Combine(directory.Trim(), executableName);
                    if (File.Exists(candidate))
                    {
                        return candidate;
                    }
                }
                catch
                {
                    // Ignore malformed PATH entries and continue.
                }
            }

            return File.Exists(fallback) ? fallback : string.Empty;
        }
    }

    internal sealed class LaunchOptions
    {
        public string NpxPath { get; set; }
        public int Port { get; set; }
        public bool UseTunnel { get; set; }
        public string Password { get; set; }
    }
}
