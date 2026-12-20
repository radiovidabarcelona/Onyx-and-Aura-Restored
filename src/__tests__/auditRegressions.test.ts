import http from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { describe, expect, it } from 'vitest';
import { escapeCsvCell, escapeHtml } from '../components/AdminAnalyticsDashboard';
import { buildNominatimSearchUrl } from '../components/maps/useAutocompleteSuggestions';
import { INITIAL_ARTISTS, INITIAL_PORTFOLIO } from '../data/initialData';
import type { DepositIntent } from '../domain/payments';
import { createFoundationApiRouter } from '../server/apiRouter';
import { InMemoryServerStateStore } from '../server/serverStore';
import { StripeHostedCheckoutService } from '../server/stripeProvider';
import type { Appointment, Artist } from '../types';
import {
  generateGoogleCalendarUrl,
  generateIcsContent,
  generateOutlookCalendarUrl,
  normalizeTimeSlotTo24h,
  resolveAppointmentDurationMinutes,
} from '../utils/calendarSync';

function buildIntent(overrides: Partial<DepositIntent>): DepositIntent {
  return {
    id: 'intent-default',
    bookingReferenceId: 'bk-default',
    artistId: 'artist-1',
    serviceId: 'srv-1',
    amountMinor: 16500,
    currency: 'USD',
    displayCurrency: 'USD',
    status: 'requires_action',
    mode: 'hosted_psp',
    providerId: 'cs_default',
    providerLabel: 'Stripe Hosted Checkout',
    isSimulated: false,
    hostedCheckoutUrl: 'https://checkout.stripe.com/c/pay/cs_default',
    createdAt: '2026-01-01T10:00:00.000Z',
    expiresAt: '2026-12-31T23:59:59.000Z',
    ...overrides,
  };
}

describe('Audit Regression Suite', () => {
  describe('Seed data & portfolio artist attribution integrity', () => {
    it('attributes port-gaudi to Mateo Rossi (artist-4 / mateo_trencadis) and keeps unique artist handles', () => {
      const gaudi = INITIAL_PORTFOLIO.find((item) => item.id === 'port-gaudi');
      expect(gaudi).toBeDefined();
      expect(gaudi?.artistId).toBe('artist-4');
      expect(gaudi?.artistName).toBe('Mateo Rossi');
      expect(gaudi?.artistHandle).toBe('mateo_trencadis');

      const handles = INITIAL_ARTISTS.map((a) => a.handle);
      const igHandles = INITIAL_ARTISTS.map((a) => a.igHandle);
      expect(new Set(handles).size).toBe(handles.length);
      expect(new Set(igHandles).size).toBe(igHandles.length);
    });
  });

  describe('Time slot normalization & exact service duration in calendar exports', () => {
    it('normalizes 12h and 24h time slots to canonical HH:MM and rejects invalid times', () => {
      expect(normalizeTimeSlotTo24h('02:30 PM')).toBe('14:30');
      expect(normalizeTimeSlotTo24h('12:00 AM')).toBe('00:00');
      expect(normalizeTimeSlotTo24h('12:15 PM')).toBe('12:15');
      expect(normalizeTimeSlotTo24h('9:05')).toBe('09:05');
      expect(normalizeTimeSlotTo24h('25:00')).toBeNull();
      expect(normalizeTimeSlotTo24h('13:00 PM')).toBeNull();
      expect(normalizeTimeSlotTo24h('not-a-time')).toBeNull();
    });

    it('uses appointment durationMinutes or matching artist service duration instead of hardcoded 120m', () => {
      const artist = {
        ...INITIAL_ARTISTS[0],
        services: [
          {
            id: 'srv-150',
            name: 'Architectural Sculpture',
            description: 'Custom sculpted extension',
            durationMinutes: 150,
            priceUSD: 190,
            category: 'Architectural Nail Extension' as const,
          },
        ],
      } as Artist;

      const apt: Appointment = {
        id: 'apt-dur-1',
        clientName: 'Sofia',
        clientPhone: '+34600111222',
        clientEmail: 'sofia@example.com',
        artistId: artist.id,
        artistName: artist.name,
        artistAvatar: artist.avatar,
        serviceId: 'srv-150',
        serviceName: 'Architectural Sculpture',
        price: 190,
        currency: 'USD',
        date: '2026-06-15',
        timeSlot: '10:00',
        durationMinutes: 90,
        status: 'confirmed',
        remindersEnabled: true,
        pushReminderScheduled: true,
        smsReminderScheduled: true,
        createdAt: '2026-06-01T10:00:00.000Z',
      };

      expect(resolveAppointmentDurationMinutes(apt, artist)).toBe(90);
      expect(resolveAppointmentDurationMinutes({ serviceId: 'srv-150' }, artist)).toBe(150);
      expect(resolveAppointmentDurationMinutes({ serviceId: 'missing' }, artist)).toBe(120);

      const ics90 = generateIcsContent(apt, artist);
      const dtStartMatch = ics90.match(/DTSTART:(\d{8}T\d{6}Z)/);
      const dtEndMatch = ics90.match(/DTEND:(\d{8}T\d{6}Z)/);
      expect(dtStartMatch).toBeTruthy();
      expect(dtEndMatch).toBeTruthy();

      const parseIcsUtc = (s: string) =>
        Date.UTC(
          Number(s.slice(0, 4)),
          Number(s.slice(4, 6)) - 1,
          Number(s.slice(6, 8)),
          Number(s.slice(9, 11)),
          Number(s.slice(11, 13)),
          Number(s.slice(13, 15))
        );
      const diffMinutes = (parseIcsUtc(dtEndMatch![1]) - parseIcsUtc(dtStartMatch![1])) / 60_000;
      expect(diffMinutes).toBe(90);

      const gcalUrl = generateGoogleCalendarUrl({ ...apt, durationMinutes: undefined }, artist);
      const datesParam = new URL(gcalUrl).searchParams.get('dates') ?? '';
      const [gStart, gEnd] = datesParam.split('/');
      expect((parseIcsUtc(gEnd) - parseIcsUtc(gStart)) / 60_000).toBe(150);

      const outlookUrl = generateOutlookCalendarUrl({ ...apt, durationMinutes: undefined }, artist);
      const outStart = Date.parse(new URL(outlookUrl).searchParams.get('startdt') ?? '');
      const outEnd = Date.parse(new URL(outlookUrl).searchParams.get('enddt') ?? '');
      expect((outEnd - outStart) / 60_000).toBe(150);
    });
  });

  describe('CSV formula-injection & HTML XSS sanitization helpers', () => {
    it('neutralizes CSV spreadsheet formulas and escapes embedded quotes', () => {
      expect(escapeCsvCell('=CMD|"/C calc"!A0')).toBe(`"'=CMD|""/C calc""!A0"`);
      expect(escapeCsvCell('+1+1')).toBe(`"'+1+1"`);
      expect(escapeCsvCell('-2*3')).toBe(`"'-2*3"`);
      expect(escapeCsvCell('@SUM(1,2)')).toBe(`"'@SUM(1,2)"`);
      expect(escapeCsvCell('\tleading')).toBe(`"'\tleading"`);
      expect(escapeCsvCell('\rleading')).toBe(`"'\rleading"`);
      expect(escapeCsvCell('Safe "Text"')).toBe(`"Safe ""Text"""`);
    });

    it('escapes HTML meta-characters cleanly', () => {
      expect(escapeHtml(`<script>alert("xss" & '1')</script>`)).toBe(
        '&lt;script&gt;alert(&quot;xss&quot; &amp; &#39;1&#39;)&lt;/script&gt;'
      );
    });
  });

  describe('Server store unreviewed captured intent retention & API 12h time normalization', () => {
    it('retains unreviewed captured deposit intents when evicting at capacity', async () => {
      const store = new InMemoryServerStateStore();

      const unreviewedCaptured = buildIntent({
        id: 'intent-keep-review',
        bookingReferenceId: 'bk-keep-review',
        status: 'captured',
        ownerCredentialId: 'cred-reviewer',
      });
      await store.saveDepositIntent(unreviewedCaptured);

      for (let i = 0; i < 505; i++) {
        await store.saveDepositIntent(
          buildIntent({
            id: `intent-temp-${i}`,
            bookingReferenceId: `bk-temp-${i}`,
            status: i % 2 === 0 ? 'requires_action' : 'canceled',
            expiresAt: '2026-12-31T23:59:59.000Z',
          })
        );
      }

      const retained = await store.getDepositIntent('intent-keep-review');
      expect(retained).toBeDefined();
      expect(retained?.status).toBe('captured');
    });

    it('accepts 12h appointmentTimeSlot ("02:30 PM") on /api/payments/checkout-session and rejects malformed slots', async () => {
      const stateStore = new InMemoryServerStateStore();
      const stripeService = new StripeHostedCheckoutService({
        store: stateStore,
        secretKey: 'sk_test_reg_12h',
        webhookSecret: 'whsec_test_reg_12h',
        fetchFn: () =>
          Promise.resolve(
            new Response(
              JSON.stringify({ id: 'cs_reg_1', url: 'https://checkout.stripe.com/c/pay/cs_reg_1' }),
              { status: 200 }
            )
          ),
      });

      const app = express();
      app.use('/api', createFoundationApiRouter({ stateStore, stripeService }));
      const server = http.createServer(app);
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));

      try {
        const port = (server.address() as AddressInfo).port;
        const okRes = await fetch(`http://127.0.0.1:${port}/api/payments/checkout-session`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            bookingReferenceId: 'apt-12h-slot',
            artistId: 'artist-1',
            serviceId: 'srv-1',
            tipPercentage: 0,
            appointmentDate: '2026-07-04',
            appointmentTimeSlot: '02:30 PM',
          }),
        });
        expect(okRes.status).toBe(201);
        const okJson = (await okRes.json()) as {
          intent: { appointmentTimeSlot?: string };
        };
        expect(okJson.intent.appointmentTimeSlot).toBe('14:30');

        const badRes = await fetch(`http://127.0.0.1:${port}/api/payments/checkout-session`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            bookingReferenceId: 'apt-bad-slot',
            artistId: 'artist-1',
            serviceId: 'srv-1',
            tipPercentage: 0,
            appointmentTimeSlot: '99:99',
          }),
        });
        expect(badRes.status).toBe(400);
      } finally {
        await new Promise<void>((resolve, reject) =>
          server.close((err) => (err ? reject(err) : resolve()))
        );
      }
    });
  });

  describe('OpenStreetMap Nominatim search URL builder', () => {
    it('allows global searches without hard region locks and biases softly with finite viewbox coordinates', () => {
      const biased = new URL(
        buildNominatimSearchUrl({
          query: 'Ginza Tokyo',
          language: 'en',
          biasLat: 41.39,
          biasLng: 2.16,
        })
      );
      expect(biased.searchParams.get('q')).toBe('Ginza Tokyo');
      expect(biased.searchParams.get('countrycodes')).toBeNull();
      expect(biased.searchParams.get('bounded')).toBeNull();
      expect(biased.searchParams.get('viewbox')).toContain('41.5100');

      const unbiased = new URL(
        buildNominatimSearchUrl({
          query: 'SoHo NYC',
          language: 'ru',
        })
      );
      expect(unbiased.searchParams.get('q')).toBe('SoHo NYC');
      expect(unbiased.searchParams.get('viewbox')).toBeNull();
      expect(unbiased.searchParams.get('accept-language')).toBe('ru,en');
    });
  });
});
