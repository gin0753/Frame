import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import Loading from '@/components/layout/page-loading';

it('announces a neutral loading state without controls or content skeletons', () => {
  const { container } = render(<Loading />);

  expect(screen.getByRole('status')).toHaveTextContent('Loading page');
  expect(screen.getAllByRole('status')).toHaveLength(1);
  expect(screen.queryByText('BRINGING THE PICTURE INTO FOCUS')).toBeNull();
  expect(
    container.querySelector(
      'a, button, input, select, textarea, [tabindex], canvas, .skeleton',
    ),
  ).toBeNull();
});
