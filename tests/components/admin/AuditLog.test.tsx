import { fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { flushPromises, renderAz, stubFetch } from '../../helpers/components';
import { AuditLog } from '@/components/admin/AuditLog';

function entry(id: string, action: string) {
  return {
    id,
    at: '2026-12-09T10:00:00.000Z',
    actorType: 'staff',
    actorId: null,
    permission: null,
    action,
    entityType: null,
    entityId: null,
    before: null,
    after: null,
    metadata: null,
    requestId: null,
    ip: null,
  };
}

describe('AuditLog table labels', () => {
  it('shows the Azerbaijani label for a known action and the raw code for an unknown one', async () => {
    stubFetch((_method, path) => {
      if (path === '/api/v1/admin/audit-log') {
        return {
          status: 200,
          body: {
            items: [entry('a1', 'staff.user.disabled'), entry('a2', 'vendor.future.event')],
            nextCursor: null,
          },
        };
      }
      return { status: 404, body: {} };
    });

    renderAz(<AuditLog />);
    await flushPromises();

    const knownRow = screen.getByText('İstifadəçi deaktiv edildi').closest('tr');
    expect(knownRow).not.toBeNull();

    // Fallback: an unknown code keeps its raw text in the row and never gets an invented label.
    const unknownRow = screen.getAllByText('vendor.future.event')[0]?.closest('tr');
    expect(unknownRow).not.toBeNull();
    expect(unknownRow?.textContent).toContain('vendor.future.event');
    expect(within(unknownRow as HTMLElement).queryByText('İstifadəçi deaktiv edildi')).toBeNull();
  });
});

describe('AuditLog drawer', () => {
  it('closes when the backdrop is clicked, not when the press started inside', async () => {
    const { default: userEvent } = await import('@testing-library/user-event');
    stubFetch((_m, path) =>
      path === '/api/v1/admin/audit-log'
        ? { status: 200, body: { items: [entry('a1', 'staff.user.disabled')], nextCursor: null } }
        : { status: 404, body: {} },
    );
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
      this.setAttribute('open', '');
    };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
      this.removeAttribute('open');
      this.dispatchEvent(new Event('close'));
    };
    renderAz(<AuditLog />);
    await flushPromises();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Ətraflı' }));
    const dialog = document.querySelector('dialog') as HTMLDialogElement;
    expect(dialog.hasAttribute('open')).toBe(true);
    // Press began inside the panel: a click on the dialog element must not close it.
    fireEvent.click(dialog, { clientX: -5, clientY: -5 });
    expect(dialog.hasAttribute('open')).toBe(true);
    // Press and release on the backdrop (outside the zero-size jsdom rect) closes it.
    fireEvent.pointerDown(dialog, { clientX: -5, clientY: -5 });
    fireEvent.click(dialog, { clientX: -5, clientY: -5 });
    expect(dialog.hasAttribute('open')).toBe(false);
    // The visible close button works too.
    await userEvent.setup().click(screen.getByRole('button', { name: 'Ətraflı' }));
    await userEvent.setup().click(screen.getByRole('button', { name: 'Bağla' }));
    expect(dialog.hasAttribute('open')).toBe(false);
  });
});
