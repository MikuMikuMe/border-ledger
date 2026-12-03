import { expect, it } from 'vitest';
import { applyMobileAlertReview } from '../worker/mobile-review';
import { createAlertFixture, event, postAlerts } from './helpers/alerts';
import { OWNER_LEDGER } from './helpers/tenants';

it('does not mutate the alert projection or links when review allocation is invalid', async () => {
  const { db } = await createAlertFixture();
  const alert = event();
  expect((await postAlerts(db, [alert])).status).toBe(200);
  const projection = db.prepare('SELECT state, revision FROM alert_projections WHERE event_id = ?').bind(alert.eventId);
  const before = await projection.first();
  expect(before).toMatchObject({ revision: 1 });

  await expect(applyMobileAlertReview(db, OWNER_LEDGER, alert.eventId, {
    expectedRevision: 1,
    decision: 'link',
    targetId: 'statement-target',
    relation: 'confirms',
    allocatedMoney: { currency: 'XYZ', amountMinor: 1 },
  })).rejects.toMatchObject({ code: 'invalid_request', status: 400 });

  await expect(projection.first()).resolves.toEqual(before);
  await expect(db.prepare('SELECT COUNT(*) AS count FROM alert_event_links').first()).resolves.toEqual({ count: 0 });
});
