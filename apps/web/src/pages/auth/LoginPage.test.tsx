import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../../lib/auth';
import LoginPage from './LoginPage';

type Handler = (body: Record<string, unknown>) => { status: number; body: unknown };
let routes: Record<string, Handler>;

beforeEach(() => {
    routes = { '/auth/refresh': () => ({ status: 401, body: { code: 'UNAUTHORIZED', message: 'Please sign in' } }) };
    vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string, init?: RequestInit) => {
            const path = new URL(url).pathname.replace('/api/v1', '');
            const handler = routes[path];
            const res = handler ? handler(init?.body ? JSON.parse(String(init.body)) : {}) : { status: 404, body: {} };
            return new Response(JSON.stringify(res.body), { status: res.status, headers: { 'Content-Type': 'application/json' } });
        })
    );
});
afterEach(() => vi.unstubAllGlobals());

function renderLogin() {
    const router = createMemoryRouter([{ path: '/', element: <LoginPage /> }]);
    return render(
        <QueryClientProvider client={new QueryClient()}>
            <AuthProvider>
                <RouterProvider router={router} />
            </AuthProvider>
        </QueryClientProvider>
    );
}

describe('LoginPage', () => {
    it('shows the server error for a wrong password', async () => {
        routes['/auth/login'] = () => ({ status: 401, body: { code: 'UNAUTHORIZED', message: 'Wrong email or password' } });
        renderLogin();
        await userEvent.type(screen.getByLabelText('Email'), 'a@b.co');
        await userEvent.type(screen.getByLabelText(/^Password/), 'nope nope');
        await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
        expect(await screen.findByRole('alert')).toHaveTextContent('Wrong email or password');
    });

    it('walks a new phone number through code and name', async () => {
        const verifyBodies: Record<string, unknown>[] = [];
        routes['/auth/otp/request'] = () => ({ status: 200, body: { expiresIn: 600, resendAfter: 30 } });
        routes['/auth/otp/verify'] = (body) => {
            verifyBodies.push(body);
            return body.name
                ? { status: 200, body: { accessToken: 't', expiresIn: 900, user: { id: 'u1', name: 'Ravi' } } }
                : { status: 400, body: { code: 'NAME_REQUIRED', message: 'Tell us your name' } };
        };
        renderLogin();
        await userEvent.click(screen.getByRole('radio', { name: 'Phone' }));
        await userEvent.type(screen.getByLabelText('Mobile number'), '9876543210');
        await userEvent.click(screen.getByRole('button', { name: 'Send code' }));
        await userEvent.type(await screen.findByLabelText('Enter the code'), '123456');
        await userEvent.click(screen.getByRole('button', { name: 'Verify' }));
        await userEvent.type(await screen.findByLabelText('What should friends call you?'), 'Ravi');
        await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
        await waitFor(() => expect(verifyBodies).toHaveLength(2));
        expect(verifyBodies[1]).toEqual({ phone: '9876543210', code: '123456', name: 'Ravi' });
        expect(screen.getByRole('button', { name: /Resend in \d+s/ })).toBeDisabled();
    });
});
