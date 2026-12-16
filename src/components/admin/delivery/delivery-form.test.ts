import { describe, expect, it } from 'vitest';
import type { AdminFailure } from '../admin-api';
import type { PickupPoint, Rate } from './delivery-api';
import { buildBody, draftFrom, parseAreas, serverErrors } from './delivery-form';

const ID = '0199c0de-0000-7000-8000-000000000001';
const failure = (fields: Record<string, string>): AdminFailure => ({
  ok: false,
  status: 409,
  slug: 'conflict',
  fields,
});

describe('delivery form', () => {
  it('parses one area per line', () => {
    expect(parseAreas('Bakı, Nizami\n\n Gəncə ')).toEqual([
      { city: 'Bakı', district: 'Nizami' },
      { city: 'Gəncə', district: null },
    ]);
  });

  it('reports empty required fields', () => {
    const result = buildBody('method', draftFrom('method', null), null);
    expect(result).toMatchObject({
      ok: false,
      errors: { code: { key: 'required' }, 'az.name': { key: 'required' } },
    });
  });

  it('builds rate bodies; an empty free-over is null and ids are not patched', () => {
    const draft = { ...draftFrom('rate', null), methodId: ID, zoneId: ID, price: '3,50' };
    expect(buildBody('rate', draft, null)).toEqual({
      ok: true,
      body: { methodId: ID, zoneId: ID, priceMinor: 350, freeOverMinor: null },
    });
    const row: Rate = {
      id: ID,
      version: 1,
      methodId: ID,
      zoneId: ID,
      priceMinor: 350,
      freeOverMinor: 5000,
    };
    expect(buildBody('rate', draftFrom('rate', row), row)).toEqual({
      ok: true,
      body: { priceMinor: 350, freeOverMinor: 5000 },
    });
  });

  it('removes a saved English translation when its fields are emptied', () => {
    const row: PickupPoint = {
      id: ID,
      methodId: ID,
      status: 'active',
      translations: {
        az: { name: 'Mərkəz', address: 'Küçə 1', hours: '10-18' },
        en: { name: 'Centre', address: null, hours: null },
      },
    };
    const draft = { ...draftFrom('point', row), 'en.name': '' };
    expect(buildBody('point', draft, row)).toMatchObject({
      ok: true,
      body: { translations: { en: null } },
    });
  });

  it('places server conflicts on their control', () => {
    const zone = { ...draftFrom('zone', null), areas: 'Bakı\nGəncə' };
    expect(serverErrors('zone', zone, failure({ '1': 'duplicate' }))).toEqual({
      areas: { key: 'areaTaken', area: 'Gəncə' },
    });
    expect(serverErrors('method', {}, failure({}))).toEqual({ code: { key: 'codeTaken' } });
    expect(serverErrors('rate', {}, failure({}))).toEqual({ zoneId: { key: 'rateTaken' } });
  });
});
