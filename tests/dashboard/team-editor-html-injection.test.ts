import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Team-dashboard edit rows interpolate pages, total_field_count,
 * complexity_score, and nigo_score into HTML attribute values.
 * Those values are whatever the team API returns. A finite number is safe.
 * A string that closes the attribute is parsed as markup when Edit is clicked.
 *
 * These assertions are the safe behavior. They fail while the editor still
 * writes the raw API value into the row.
 */

const VICTIM_USER_ID = 'user_victim_1';

/** Attribute breakout returned by the team API when one of these fields is stored as text. */
const OVERLAY =
  '"><iframe src="https://attacker.example/overlay" style="position:fixed;top:0;left:0;width:100vw;height:100vh;border:0;z-index:99999"></iframe><input value="';

/**
 * CSS.escape, which the editor uses to find the row. jsdom 25.0.1 does not
 * implement it. This follows CSSOM "serialize an identifier" and the CSS Syntax
 * definition of a non-ASCII ident code point.
 */
function isNonAsciiIdentCodePoint(code: number): boolean {
  return code === 0x00b7
    || (code >= 0x00c0 && code <= 0x00d6)
    || (code >= 0x00d8 && code <= 0x00f6)
    || (code >= 0x00f8 && code <= 0x037d)
    || (code >= 0x037f && code <= 0x1fff)
    || code === 0x200c
    || code === 0x200d
    || code === 0x203f
    || code === 0x2040
    || (code >= 0x2070 && code <= 0x218f)
    || (code >= 0x2c00 && code <= 0x2fef)
    || (code >= 0x3001 && code <= 0xd7ff)
    || (code >= 0xf900 && code <= 0xfdcf)
    || (code >= 0xfdf0 && code <= 0xfffd)
    || code >= 0x10000;
}

function escapeCodePoint(code: number): string {
  return `\\${code.toString(16)} `;
}

function cssEscape(ident: string): string {
  let result = '';
  const first = ident.charCodeAt(0);
  for (let index = 0; index < ident.length; index += 1) {
    const code = ident.charCodeAt(index);
    if (code === 0) {
      result += '\uFFFD';
    } else if ((code >= 0x01 && code <= 0x1f) || code === 0x7f) {
      result += escapeCodePoint(code);
    } else if (index === 0 && code >= 0x30 && code <= 0x39) {
      result += escapeCodePoint(code);
    } else if (index === 1 && code >= 0x30 && code <= 0x39 && first === 0x2d) {
      result += escapeCodePoint(code);
    } else if (index === 0 && code === 0x2d && ident.length === 1) {
      result += '\\-';
    } else if (
      isNonAsciiIdentCodePoint(code)
      || code === 0x2d
      || code === 0x5f
      || (code >= 0x30 && code <= 0x39)
      || (code >= 0x41 && code <= 0x5a)
      || (code >= 0x61 && code <= 0x7a)
    ) {
      result += ident[index];
    } else {
      result += `\\${ident[index]}`;
    }
  }
  return result;
}

const DASHBOARD_HTML = `
  <div id="loadingState"></div>
  <div id="emptyState" style="display: none;"></div>
  <span id="formCount"></span>
  <input id="searchInput" />
  <select id="filterSelect"><option value="all">All Forms</option></select>
  <table id="formsTable">
    <thead><tr id="tableHeaderRow"></tr></thead>
    <tbody id="formsTableBody"></tbody>
  </table>
`;

interface TeamForm {
  user_id: string;
  analysis_id: string;
  form_name: string;
  entity_name: string;
  source_url: string;
  pages: number | string;
  total_field_count: number | string;
  complexity_score: number | string;
  nigo_score: number | string;
  confidence_tier: string;
  action_type: string;
  analyzed_at: number;
  llm_model: string;
  signature_required: boolean;
  notarization_required: boolean;
  attachments_required: boolean;
  payment_required: boolean;
}

function teamForm(overrides: Partial<TeamForm> = {}): TeamForm {
  return {
    user_id: VICTIM_USER_ID,
    analysis_id: '1',
    form_name: 'Victim W4',
    entity_name: 'Example Agency',
    source_url: 'https://agency.example/forms/w4.pdf',
    pages: 2,
    total_field_count: 4,
    complexity_score: 3,
    nigo_score: 1,
    confidence_tier: 'High',
    action_type: 'submit',
    analyzed_at: 1_700_000_000_000,
    llm_model: 'Gemini 2.5 Flash',
    signature_required: false,
    notarization_required: false,
    attachments_required: false,
    payment_required: false,
    ...overrides,
  };
}

const domReadyHandlers: EventListener[] = [];
const realAddEventListener = document.addEventListener.bind(document);

function installDomReadyTracker(): void {
  document.addEventListener = ((
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | AddEventListenerOptions,
  ) => {
    if (type === 'DOMContentLoaded' && typeof listener === 'function') {
      domReadyHandlers.push(listener);
    }
    realAddEventListener(type, listener, options);
  }) as typeof document.addEventListener;
}

function clearDomReadyHandlers(): void {
  for (const handler of domReadyHandlers) {
    document.removeEventListener('DOMContentLoaded', handler);
  }
  domReadyHandlers.length = 0;
}

async function openTeamDashboard(forms: TeamForm[]): Promise<void> {
  clearDomReadyHandlers();
  vi.resetModules();
  (globalThis as { CSS?: { escape: (ident: string) => string } }).CSS = { escape: cssEscape };
  document.body.innerHTML = DASHBOARD_HTML;
  window.alert = () => undefined;
  window.confirm = () => true;

  await chrome.storage.local.set({ userId: VICTIM_USER_ID });

  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/team/forms')) {
        return new Response(JSON.stringify({ ok: true, forms }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      throw new Error(`Unexpected request: ${url}`);
    }),
  );

  await import('../../src/dashboard/team/index');
  document.dispatchEvent(new Event('DOMContentLoaded'));

  await vi.waitUntil(() => document.querySelector('.edit-btn') !== null, { timeout: 3000 });
}

function clickEdit(): void {
  const button = document.querySelector('.edit-btn');
  if (!(button instanceof HTMLButtonElement)) {
    throw new Error('Edit button was not rendered for the matching user id');
  }
  button.click();
}

function expectFiniteNumberInput(name: string): void {
  const input = document.querySelector(`input[name="${name}"]`);
  expect(input, name).toBeInstanceOf(HTMLInputElement);
  if (!(input instanceof HTMLInputElement)) return;
  expect(input.value, name).toMatch(/^-?\d+(?:\.\d+)?$/);
  expect(input.value, name).not.toContain('<');
  expect(input.value, name).not.toContain('>');
  expect(input.value, name).not.toContain('"');
}

function expectNoBreakout(): void {
  expect(document.querySelector('iframe')).toBeNull();
  expect(document.querySelector('script')).toBeNull();
  expect(document.querySelector('object, embed')).toBeNull();
  const srcHolders = document.querySelectorAll('[src]');
  for (const element of srcHolders) {
    const src = element.getAttribute('src') || '';
    expect(src).not.toContain('attacker.example');
  }
}

describe('team form editor numeric fields', () => {
  beforeEach(() => {
    installDomReadyTracker();
  });

  afterEach(() => {
    clearDomReadyHandlers();
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
  });

  it('renders a finite pages value instead of API markup when Edit is clicked', async () => {
    await openTeamDashboard([teamForm({ pages: OVERLAY })]);
    expect(document.querySelector('iframe')).toBeNull();

    clickEdit();

    expectNoBreakout();
    expectFiniteNumberInput('pages');
    expectFiniteNumberInput('total_field_count');
    expectFiniteNumberInput('complexity_score');
    expectFiniteNumberInput('nigo_score');
  });

  it('renders a finite field count instead of API markup when Edit is clicked', async () => {
    await openTeamDashboard([teamForm({ total_field_count: OVERLAY })]);
    clickEdit();

    expectNoBreakout();
    expectFiniteNumberInput('total_field_count');
  });

  it('renders a finite NIGO score instead of API markup when Edit is clicked', async () => {
    await openTeamDashboard([teamForm({ nigo_score: OVERLAY })]);
    clickEdit();

    expectNoBreakout();
    expectFiniteNumberInput('nigo_score');
  });

  it('renders a finite complexity score instead of API markup when Edit is clicked', async () => {
    await openTeamDashboard([teamForm({ complexity_score: OVERLAY })]);
    clickEdit();

    expectNoBreakout();
    expectFiniteNumberInput('complexity_score');
  });

  it('keeps ordinary numbers in the edit inputs', async () => {
    await openTeamDashboard([
      teamForm({
        pages: 5,
        total_field_count: 12,
        complexity_score: 7,
        nigo_score: 2,
      }),
    ]);
    clickEdit();

    expectNoBreakout();
    expect(document.querySelector<HTMLInputElement>('input[name="pages"]')?.value).toBe('5');
    expect(document.querySelector<HTMLInputElement>('input[name="total_field_count"]')?.value).toBe('12');
    expect(document.querySelector<HTMLInputElement>('input[name="complexity_score"]')?.value).toBe('7');
    expect(document.querySelector<HTMLInputElement>('input[name="nigo_score"]')?.value).toBe('2');
  });
});
