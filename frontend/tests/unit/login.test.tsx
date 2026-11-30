import { describe, expect, it } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import LoginPage from '@/app/login/page';
import { Providers } from '@/components/providers';

describe('LoginPage component & validation', () => {
  it('renders login form, demo personas, and validates invalid inputs', async () => {
    render(
      <Providers>
        <LoginPage />
      </Providers>
    );

    expect(screen.getByText(/Sign in to your workspace/i)).toBeInTheDocument();
    expect(screen.getByText('ADMINISTRATOR')).toBeInTheDocument();
    expect(screen.getByText('PAYROLL_SPECIALIST')).toBeInTheDocument();

    // Clicking a demo persona populates email & password
    fireEvent.click(screen.getByText('Aisha Patel'));
    const emailInput = screen.getByLabelText(/Work Email/i) as HTMLInputElement;
    expect(emailInput.value).toBe('employee@peoplecore.local');

    // Entering invalid short password triggers Zod validation message
    const pwInput = screen.getByLabelText(/Password/i);
    fireEvent.change(pwInput, { target: { value: '123' } });
    fireEvent.click(screen.getByRole('button', { name: /Sign In/i }));

    await waitFor(() => {
      expect(screen.getByText(/Password must be at least 6 characters/i)).toBeInTheDocument();
    });
  });
});
