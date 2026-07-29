using System;

namespace CodexAppWatchdog
{
    internal static class TestRunner
    {
        private static int failures;

        private static void Main()
        {
            Run("parses generated tunnel URL", delegate
            {
                Uri parsed = TunnelOutputParser.ParseTunnelUrl(
                    "  Tunnel:   https://actual-quick-tunnel.trycloudflare.com");
                Assert(parsed != null);
                Assert(parsed.Host == "actual-quick-tunnel.trycloudflare.com");
            });

            Run("rejects trycloudflare API URL", delegate
            {
                Uri parsed = TunnelOutputParser.ParseTunnelUrl(
                    "  Tunnel:   https://api.trycloudflare.com");
                Assert(parsed == null);
            });

            Run("parses actual bound port", delegate
            {
                Assert(TunnelOutputParser.ParseBoundPort(
                    "  Bind:     http://0.0.0.0:5901") == 5901);
            });

            Run("accepts only a Codex Web page", delegate
            {
                Assert(EndpointHealthProbe.IsHealthyResponse(
                    200,
                    "<html><title>Codex Web</title></html>"));
                Assert(!EndpointHealthProbe.IsHealthyResponse(
                    200,
                    "<html><title>Cloudflare error</title></html>"));
                Assert(!EndpointHealthProbe.IsHealthyResponse(
                    502,
                    "<html><title>Codex Web</title></html>"));
            });

            Run("limits restarts in a rolling window", delegate
            {
                DateTime start = new DateTime(2026, 7, 29, 12, 0, 0);
                RestartBudget budget = new RestartBudget(5, TimeSpan.FromMinutes(30));
                for (int index = 0; index < 5; index++)
                {
                    Assert(budget.CanRestart(start.AddMinutes(index)));
                    budget.Record(start.AddMinutes(index));
                }
                Assert(!budget.CanRestart(start.AddMinutes(10)));
                Assert(budget.CanRestart(start.AddMinutes(31)));
            });

            if (failures > 0)
            {
                Environment.ExitCode = 1;
                Console.Error.WriteLine(failures + " test(s) failed.");
                return;
            }

            Console.WriteLine("All CodexApp Watchdog tests passed.");
        }

        private static void Run(string name, Action test)
        {
            try
            {
                test();
                Console.WriteLine("PASS " + name);
            }
            catch (Exception error)
            {
                failures++;
                Console.Error.WriteLine("FAIL " + name + ": " + error.Message);
            }
        }

        private static void Assert(bool condition)
        {
            if (!condition)
            {
                throw new InvalidOperationException("assertion failed");
            }
        }
    }
}
