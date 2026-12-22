import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import ConsentGate from '../components/ConsentGate';
import AgreementGate from '../components/AgreementGate';

vi.mock('../api/consent', () => ({
  getConsent: vi.fn().mockResolvedValue({ required_version: '2026-12', accepted_version: null, accepted: null }),
  acceptConsent: vi.fn(),
  needsConsent: (c: { required_version: string | null; accepted_version: string | null } | null) =>
    !!c?.required_version && c.accepted_version !== c.required_version,
}));
vi.mock('../api/agreement', () => ({
  getAgreement: vi.fn().mockResolvedValue({ required_version: '2026-12', accepted_version: null, accepted: null }),
  acceptAgreement: vi.fn(),
  needsAgreement: (a: { required_version: string | null; accepted_version: string | null } | null) =>
    !!a?.required_version && a.accepted_version !== a.required_version,
}));
vi.mock('../api/auth', () => ({ logout: vi.fn() }));
vi.mock('../api/net', () => ({ OfflineError: class extends Error {}, retryUnlessOffline: () => false }));

function renderGate(node: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>{node}</MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('legal links in gates open in a new tab without referrer', () => {
  it('consent links carry target=_blank and rel=noreferrer', async () => {
    renderGate(<ConsentGate><p>inside</p></ConsentGate>);
    const privacy = await screen.findByRole('link', { name: 'política de privacidad' });
    expect(privacy).toHaveAttribute('href', '/privacidad');
    expect(privacy).toHaveAttribute('target', '_blank');
    expect(privacy).toHaveAttribute('rel', 'noreferrer');
    const terms = screen.getByRole('link', { name: 'condiciones de uso' });
    expect(terms).toHaveAttribute('href', '/condiciones');
    expect(terms).toHaveAttribute('target', '_blank');
    expect(terms).toHaveAttribute('rel', 'noreferrer');
  });

  it('agreement link carries target=_blank and rel=noreferrer', async () => {
    renderGate(<AgreementGate><p>inside</p></AgreementGate>);
    const link = await screen.findByRole('link', { name: 'su propia página' });
    expect(link).toHaveAttribute('href', '/acuerdo-encargado');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noreferrer');
  });
});
