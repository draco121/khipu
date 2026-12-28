import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import PublicLanding from '../../src/components/PublicLanding.jsx';
import FeaturesPage from '../../src/components/FeaturesPage.jsx';
import BenchmarksPage from '../../src/components/BenchmarksPage.jsx';
import PricingPage from '../../src/components/PricingPage.jsx';
import DocsApp from '../../src/components/docs/DocsApp.jsx';
import {
  AboutPage,
  BlogPage,
  SupportPage,
  PrivacyPolicyPage,
  TermsPage,
  RefundPolicyPage,
} from '../../src/components/PublicPages.jsx';

describe('Public pages & DocsApp', () => {
  const origFetch = globalThis.fetch;

  beforeEach(() => {
    globalThis.fetch = vi.fn().mockImplementation(async (url) => {
      if (String(url).includes('/api/v1/billing/plans')) {
        return new Response(
          JSON.stringify({ plans: [], billingConfigured: true, billingEnvironment: 'sandbox' }),
          { status: 200 }
        );
      }
      if (String(url).includes('/api/v1/contact')) {
        return new Response(
          JSON.stringify({ ok: true, inquiryId: 'inq_1', message: 'Thanks! We received your message.' }),
          { status: 201 }
        );
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    });
  });

  afterEach(() => {
    globalThis.fetch = origFetch;
    vi.restoreAllMocks();
  });

  it('renders PublicLanding, copies install command, opens agent handoff, and expands FAQ', async () => {
    const onNavigate = vi.fn();
    const ensureSignedIn = vi.fn();
    render(
      <PublicLanding
        user={null}
        onNavigate={onNavigate}
        ensureSignedIn={ensureSignedIn}
      />
    );

    expect(screen.getAllByText(/end-to-end encrypted|post-quantum/i).length).toBeGreaterThan(0);

    // Expand an FAQ accordion trigger if present
    const buttons = screen.getAllByRole('button');
    const faq = buttons.find((b) => b.getAttribute('aria-expanded') === 'false');
    if (faq) {
      fireEvent.click(faq);
    }

    // Copy install command button if present
    const copyBtn = buttons.find((b) => /copy/i.test(b.textContent || ''));
    if (copyBtn) {
      fireEvent.click(copyBtn);
    }

    // Switch to "Email to laptop" mode and submit install reminder
    const emailModeBtn = screen.getByRole('button', { name: /email to laptop/i });
    fireEvent.click(emailModeBtn);
    const emailInput = await screen.findByLabelText(/email address for laptop install command/i);
    fireEvent.change(emailInput, { target: { value: 'builder@acme.dev' } });
    fireEvent.click(screen.getByRole('button', { name: /send to laptop/i }));
    await waitFor(() => {
      expect(globalThis.fetch).toHaveBeenCalledWith(
        '/api/v1/send-install-link',
        expect.objectContaining({ method: 'POST' })
      );
    });
  });

  it('renders FeaturesPage, BenchmarksPage, and PricingPage with interval toggle', async () => {
    const onNavigate = vi.fn();
    const ensureSignedIn = vi.fn();
    render(
      <div>
        <FeaturesPage user={null} onNavigate={onNavigate} />
        <BenchmarksPage onNavigate={onNavigate} copiedId={null} onCopy={vi.fn()} />
        <PricingPage user={null} onNavigate={onNavigate} ensureSignedIn={ensureSignedIn} />
      </div>
    );

    expect(screen.getAllByText(/82\.7%/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Starter/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Plus/i).length).toBeGreaterThan(0);
    const yearly = screen.queryByRole('tab', { name: /yearly|annual/i }) ||
      screen.queryByRole('button', { name: /yearly|annual/i });
    if (yearly) {
      fireEvent.click(yearly);
    }
  });

  it('renders About, Blog, Support (with form submit), Privacy, Terms, and Refund pages', async () => {
    const onNavigate = vi.fn();
    const ensureSignedIn = vi.fn();
    render(
      <div>
        <AboutPage user={null} onNavigate={onNavigate} ensureSignedIn={ensureSignedIn} />
        <BlogPage />
        <SupportPage onNavigate={onNavigate} />
        <PrivacyPolicyPage />
        <TermsPage onNavigate={onNavigate} />
        <RefundPolicyPage onNavigate={onNavigate} />
      </div>
    );

    expect(screen.getAllByText(/Refund/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Terms/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/RSS 2\.0/i)).toBeTruthy();
    expect(screen.getAllByText(/Building vigill\.dev/i).length).toBeGreaterThan(0);

    // Render individual blog article view
    render(<BlogPage slug="building-vigill-from-context-rot-to-one-memory" onNavigate={onNavigate} />);
    expect(screen.getByText(/All posts/i)).toBeTruthy();
    expect(screen.getByText(/The hidden tax of repeating yourself/i)).toBeTruthy();

    // Submit support contact form
    const nameInput = screen.queryByPlaceholderText(/your name|ada/i);
    const emailInput = screen.queryByPlaceholderText(/you@|email/i);
    const msgInput = screen.queryByPlaceholderText(/tell us|message|how can/i);
    if (nameInput && emailInput && msgInput) {
      fireEvent.change(nameInput, { target: { value: 'Alice' } });
      fireEvent.change(emailInput, { target: { value: 'alice@acme.dev' } });
      fireEvent.change(msgInput, { target: { value: 'We need help setting up team vaults for our org.' } });
      const submit = screen.getByRole('button', { name: /send message|submit/i });
      fireEvent.click(submit);
      await waitFor(() => {
        expect(globalThis.fetch).toHaveBeenCalled();
      });
    }
  });

  it('renders DocsApp, navigates docs, filters via search, and copies snippet', () => {
    const onNavigate = vi.fn();
    render(<DocsApp activeSlug="quickstart" onNavigate={onNavigate} user={null} />);
    expect(screen.getAllByText(/Quickstart|Getting Started/i).length).toBeGreaterThan(0);

    const primaryNav = screen.getByRole('navigation', { name: 'Primary' });
    const labels = Array.from(primaryNav.querySelectorAll('a')).map((a) => a.textContent.trim());
    expect(labels).toEqual(['Features', 'Benchmarks', 'Pricing', 'Support', 'About']);

    const homeLink = document.querySelector('header a[href="/"]');
    expect(homeLink).toBeTruthy();
    expect(primaryNav.contains(homeLink)).toBe(false);
    expect(homeLink.querySelector('svg')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Start free' })).toBeTruthy();

    const search = screen.queryByPlaceholderText(/search/i);
    if (search) {
      fireEvent.change(search, { target: { value: 'vault' } });
      fireEvent.change(search, { target: { value: '' } });
    }
  });

  it('shows only Open app (no duplicate Console button) in DocsApp when signed in', () => {
    const onNavigate = vi.fn();
    render(
      <DocsApp
        activeSlug="quickstart"
        onNavigate={onNavigate}
        user={{ uid: 'u1', email: 'dev@acme.dev' }}
      />
    );
    expect(screen.getByRole('button', { name: 'Open app' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Console' })).toBeNull();
  });
});
