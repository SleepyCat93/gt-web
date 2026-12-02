import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Medication, MedicationLog } from '../api/clinical';
import { doseInstant, remindersFrom } from '../lib/clinical';
import { dayString } from '../lib/date';

const plugin = vi.hoisted(() => ({
  pending: [] as { id: number }[],
  scheduled: [] as { id: number; schedule: { at: Date }; extra: unknown; title: string }[][],
  cancelled: [] as number[][],
  cleared: 0,
}));

vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => true } }));
vi.mock('@capacitor/local-notifications', () => ({
  LocalNotifications: {
    requestPermissions: vi.fn(async () => ({ display: 'granted' })),
    createChannel: vi.fn(async () => undefined),
    registerActionTypes: vi.fn(async () => undefined),
    getPending: vi.fn(async () => ({ notifications: plugin.pending })),
    cancel: vi.fn(async ({ notifications }: { notifications: { id: number }[] }) => {
      plugin.cancelled.push(notifications.map((n) => n.id));
    }),
    // Everything goes: what getPending lists is what the test expects gone.
    cancelAll: vi.fn(async () => {
      plugin.cancelled.push(plugin.pending.map((n) => n.id));
    }),
    removeAllDeliveredNotifications: vi.fn(async () => {
      plugin.cleared += 1;
    }),
    schedule: vi.fn(async ({ notifications }: { notifications: (typeof plugin.scheduled)[number] }) => {
      plugin.scheduled.push(notifications);
      return { notifications };
    }),
    addListener: vi.fn(),
  },
}));

const med = (extra: Partial<Medication> = {}): Medication => ({
  id: 1,
  name: 'Metformina',
  kind: 'medication',
  dose: '850',
  unit: 'mg',
  times: ['09:00', '21:00'],
  weekdays: [],
  start: null,
  end: null,
  notes: '',
  active: true,
  ...extra,
});
const logDay = (l: MedicationLog) => dayString(new Date(l.datetime));

describe('remindersFrom', () => {
  const now = new Date('2026-12-01T10:00'); // a Tuesday

  it('lists the timed doses still to come, soonest first', () => {
    const r = remindersFrom([med()], [], now, logDay, 2);
    expect(r.map((x) => `${x.day} ${x.time}`)).toEqual(['2026-12-01 21:00', '2026-12-02 09:00', '2026-12-02 21:00']);
  });

  it('skips doses already logged, untimed or paused medication and days out of range', () => {
    const at = (t: string, id: number): MedicationLog => ({ id, medication: 1, datetime: new Date(`2026-12-01T${t}`).toISOString(), dose: '850', unit: 'mg', taken: true, site: '', notes: '' });
    const meds = [
      med({ times: ['09:00', '21:00'] }),
      med({ id: 2, name: 'Magnesio', times: [] }),
      med({ id: 3, name: 'Pausada', active: false }),
      med({ id: 4, name: 'Corta', times: ['22:00'], end: '2026-12-01' }),
      med({ id: 5, name: 'Lunes', times: ['08:00'], weekdays: [0] }),
    ];
    const r = remindersFrom(meds, [at('09:05', 5), at('20:40', 6)], now, logDay, 7);
    // Both of today's doses were logged already (the 21:00 one early, at 20:40).
    expect(r[0]).toMatchObject({ day: '2026-12-01', time: '22:00' });
    expect(r.filter((x) => x.medication.id === 4)).toHaveLength(1);
    expect(r.filter((x) => x.medication.id === 5).map((x) => x.day)).toEqual(['2026-12-07']);
    expect(r.some((x) => x.medication.id === 2 || x.medication.id === 3)).toBe(false);
  });

  it('caps the list', () => {
    expect(remindersFrom([med()], [], now, logDay, 14, 5)).toHaveLength(5);
  });
});

describe('doseInstant', () => {
  it('uses the planned time, or now today and midday another day', () => {
    const now = new Date('2026-12-01T10:17');
    expect(doseInstant('2026-12-01', '09:00', now)).toBe(new Date('2026-12-01T09:00').toISOString());
    expect(doseInstant('2026-12-01', null, now)).toBe(now.toISOString());
    expect(doseInstant('2026-11-30', null, now)).toBe(new Date('2026-11-30T12:00').toISOString());
  });
});

describe('phone reminders', () => {
  beforeEach(() => {
    localStorage.clear();
    plugin.pending = [];
    plugin.scheduled = [];
    plugin.cancelled = [];
    plugin.cleared = 0;
  });

  it('do nothing until turned on, then replace the pending ones but keep the snoozed', async () => {
    const r = await import('../api/reminders');
    const list = remindersFrom([med()], [], new Date('2026-12-01T10:00'), logDay, 1);
    await r.syncReminders(list);
    expect(plugin.scheduled).toHaveLength(0);

    expect(await r.enableReminders()).toBe('granted');
    expect(r.remindersOn()).toBe(true);
    plugin.pending = [{ id: 1 }, { id: 2 }, { id: 1_000_000_123 }];
    await r.syncReminders(list);
    expect(plugin.cancelled).toEqual([[1, 2]]);
    expect(plugin.scheduled[0]).toHaveLength(1);
    expect(plugin.scheduled[0][0]).toMatchObject({ id: 1, title: '💊 Metformina', extra: { medication: 1, day: '2026-12-01', time: '21:00' } });

    await r.snooze(plugin.scheduled[0][0] as never, new Date('2026-12-01T21:00'));
    expect(plugin.scheduled[1][0].schedule.at).toEqual(new Date('2026-12-01T21:10'));
    expect(plugin.scheduled[1][0].id).toBeGreaterThanOrEqual(1_000_000_000);

    await r.disableReminders();
    expect(r.remindersOn()).toBe(false);
    expect(plugin.cancelled.at(-1)).toEqual([1, 2, 1_000_000_123]);
  });

  it('signing out takes them off the phone', async () => {
    const r = await import('../api/reminders');
    await r.enableReminders();
    plugin.pending = [{ id: 1 }];
    r.forgetReminders();
    await vi.waitFor(() => expect(plugin.cancelled).toEqual([[1]]));
    expect(r.remindersOn()).toBe(false);
  });

  it('logout itself cancels them, without the reminders component on screen', async () => {
    const r = await import('../api/reminders');
    const { logout } = await import('../api/auth');
    await r.enableReminders();
    plugin.pending = [{ id: 1 }, { id: 1_000_000_001 }];
    logout();
    await vi.waitFor(() => expect(plugin.cancelled.at(-1)).toEqual([1, 1_000_000_001]));
    // Those already in the notification shade go too.
    await vi.waitFor(() => expect(plugin.cleared).toBeGreaterThan(0));
    expect(r.remindersOn()).toBe(false);
  });
});
