import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import AuthenticationLoading from './loading';

it('announces account loading without interactive placeholders or canvases', () => {
  const { container } = render(<AuthenticationLoading />);

  expect(screen.getByRole('status')).toHaveTextContent(
    'Loading your account page',
  );
  expect(screen.getAllByRole('status')).toHaveLength(1);
  expect(container.querySelector('[aria-hidden="true"]')).toBeTruthy();
  expect(
    container.querySelector(
      'a, button, input, select, textarea, [tabindex], canvas',
    ),
  ).toBeNull();
  expect(screen.queryByText('BRINGING THE PICTURE INTO FOCUS')).toBeNull();
});
