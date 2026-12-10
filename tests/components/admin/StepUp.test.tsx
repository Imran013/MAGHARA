import { fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { flushPromises, problem, renderAz, stubFetch } from '../../helpers/components';
import type { AdminResult } from '@/components/admin/admin-api';
import { adminFetch } from '@/components/admin/admin-api';
import { StepUpProvider, useStepUp } from '@/components/admin/StepUp';

const MUTATION = '/api/v1/admin/staff/u1/disable';
const STEP_UP = '/api/v1/admin/auth/step-up';

function Harness() {
  const run = useStepUp();
  const [outcome, setOutcome] = useState('idle');
  return (
    <>
      <button
        type="button"
        onClick={async () => {
          const result: AdminResult<unknown> = await run(() =>
            adminFetch('POST', MUTATION, { body: {} }),
          );
          setOutcome(result.ok ? 'ok' : `failed:${result.slug}`);
        }}
      >
        {'Mutate'}
      </button>
      <p data-testid="outcome">{outcome}</p>
    </>
  );
}

function renderHarness() {
  return renderAz(
    <StepUpProvider>
      <Harness />
    </StepUpProvider>,
  );
}

function mutationCalls(mock: ReturnType<typeof stubFetch>): number {
  return mock.mock.calls.filter(([url]) => String(url).startsWith(MUTATION)).length;
}

describe('StepUp', () => {
  it('opens the dialog on two-factor-required, then retries the mutation once after a valid code', async () => {
    let mutationAttempts = 0;
    const fetchMock = stubFetch((method, path, body) => {
      if (path === MUTATION) {
        mutationAttempts += 1;
        return mutationAttempts === 1
          ? { status: 401, body: problem('two-factor-required') }
          : { status: 200, body: {} };
      }
      if (path === STEP_UP && method === 'POST') {
        expect(body).toEqual({ totpCode: '123456' });
        return { status: 200, body: {} };
      }
      return { status: 404, body: {} };
    });

    const user = userEvent.setup();
    renderHarness();
    await user.click(screen.getByRole('button', { name: 'Mutate' }));
    await flushPromises();

    const dialog = document.querySelector('dialog');
    expect(dialog?.hasAttribute('open')).toBe(true);
    expect(screen.getByRole('heading', { name: 'İki addımlı doğrulama' })).toBeTruthy();

    await user.type(screen.getByLabelText('Doğrulama kodu'), '123456');
    await user.click(screen.getByRole('button', { name: 'Təsdiq et' }));
    await flushPromises();

    expect(mutationCalls(fetchMock)).toBe(2);
    expect(screen.getByTestId('outcome').textContent).toBe('ok');
    expect(dialog?.hasAttribute('open')).toBe(false);
  });

  it('does not loop: a second two-factor-required after the retry is returned without reopening the dialog', async () => {
    const fetchMock = stubFetch((_method, path) => {
      if (path === MUTATION) return { status: 401, body: problem('two-factor-required') };
      if (path === STEP_UP) return { status: 200, body: {} };
      return { status: 404, body: {} };
    });

    const user = userEvent.setup();
    renderHarness();
    await user.click(screen.getByRole('button', { name: 'Mutate' }));
    await flushPromises();
    await user.type(screen.getByLabelText('Doğrulama kodu'), '654321');
    await user.click(screen.getByRole('button', { name: 'Təsdiq et' }));
    await flushPromises();

    expect(mutationCalls(fetchMock)).toBe(2);
    expect(screen.getByTestId('outcome').textContent).toBe('failed:two-factor-required');
    expect(document.querySelector('dialog')?.hasAttribute('open')).toBe(false);
    expect(fetchMock.mock.calls.filter(([url]) => String(url) === STEP_UP)).toHaveLength(1);
  });

  it('does not open the dialog for other failures', async () => {
    stubFetch(() => ({ status: 403, body: problem('forbidden') }));
    renderHarness();
    fireEvent.click(screen.getByRole('button', { name: 'Mutate' }));
    await flushPromises();
    expect(screen.getByTestId('outcome').textContent).toBe('failed:forbidden');
    expect(document.querySelector('dialog')?.hasAttribute('open')).toBe(false);
  });
});
