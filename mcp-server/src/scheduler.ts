export interface ScheduledTask {
  id: string;
  cron: string;
  recipe: string;
  vars?: Record<string, unknown>;
  enabled: boolean;
  lastRun?: number;
  nextRun?: number;
}

export class TaskScheduler {
  private tasks = new Map<string, ScheduledTask>();
  private timers = new Map<string, ReturnType<typeof setTimeout>>();

  addTask(task: ScheduledTask) {
    this.tasks.set(task.id, task);
    if (task.enabled) this.scheduleTask(task);
  }

  removeTask(id: string) {
    const timer = this.timers.get(id);
    if (timer) clearTimeout(timer);
    this.timers.delete(id);
    this.tasks.delete(id);
  }

  enableTask(id: string) {
    const task = this.tasks.get(id);
    if (task) {
      task.enabled = true;
      this.scheduleTask(task);
    }
  }

  disableTask(id: string) {
    const task = this.tasks.get(id);
    if (task) {
      task.enabled = false;
      const timer = this.timers.get(id);
      if (timer) clearTimeout(timer);
      this.timers.delete(id);
    }
  }

  private scheduleTask(task: ScheduledTask) {
    const ms = this.parseCronToMs(task.cron);
    if (ms <= 0) return;

    const timer = setTimeout(() => {
      task.lastRun = Date.now();
      this.scheduleTask(task);
    }, ms);

    this.timers.set(task.id, timer);
    task.nextRun = Date.now() + ms;
  }

  private parseCronToMs(cron: string): number {
    const simple: Record<string, number> = {
      "@every 1m": 60_000,
      "@every 5m": 300_000,
      "@every 10m": 600_000,
      "@every 15m": 900_000,
      "@every 30m": 1_800_000,
      "@every 1h": 3_600_000,
      "@every 2h": 7_200_000,
      "@every 6h": 21_600_000,
      "@every 12h": 43_200_000,
      "@every 24h": 86_400_000,
    };

    if (simple[cron]) return simple[cron];

    const match = cron.match(/^@every\s+(\d+)(m|h|s)$/);
    if (match) {
      const n = parseInt(match[1]);
      switch (match[2]) {
        case "s": return n * 1000;
        case "m": return n * 60_000;
        case "h": return n * 3_600_000;
      }
    }

    return 0;
  }

  listTasks(): ScheduledTask[] {
    return Array.from(this.tasks.values());
  }

  getTask(id: string): ScheduledTask | undefined {
    return this.tasks.get(id);
  }

  shutdown() {
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
  }
}

export const taskScheduler = new TaskScheduler();
