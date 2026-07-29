using System;
using System.Collections.Generic;

namespace CodexAppWatchdog
{
    internal sealed class RestartBudget
    {
        private readonly Queue<DateTime> restartHistory = new Queue<DateTime>();
        private readonly int maximumRestarts;
        private readonly TimeSpan window;

        public RestartBudget(int maximumRestarts, TimeSpan window)
        {
            if (maximumRestarts < 1)
            {
                throw new ArgumentOutOfRangeException("maximumRestarts");
            }
            if (window <= TimeSpan.Zero)
            {
                throw new ArgumentOutOfRangeException("window");
            }

            this.maximumRestarts = maximumRestarts;
            this.window = window;
        }

        public int Count(DateTime now)
        {
            Prune(now);
            return restartHistory.Count;
        }

        public bool CanRestart(DateTime now)
        {
            return Count(now) < maximumRestarts;
        }

        public void Record(DateTime now)
        {
            Prune(now);
            restartHistory.Enqueue(now);
        }

        public void Reset()
        {
            restartHistory.Clear();
        }

        private void Prune(DateTime now)
        {
            DateTime cutoff = now.Subtract(window);
            while (restartHistory.Count > 0 && restartHistory.Peek() < cutoff)
            {
                restartHistory.Dequeue();
            }
        }
    }
}
