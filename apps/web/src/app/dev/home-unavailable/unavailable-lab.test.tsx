import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { HomeUnavailableLab } from './unavailable-lab';

vi.mock('@/components/visual/use-ambient-activity', () => ({
  useAmbientActivity: () => ({
    mount: false,
    running: false,
    staticOnly: true,
  }),
}));

it('offers distinct hero candidates and distinguishes unavailable from empty collections', () => {
  const { container } = render(<HomeUnavailableLab />);
  const selector = screen.getByLabelText('Hero atmosphere');
  expect(selector).toHaveValue('nebula');
  expect(screen.getByLabelText('Visibility')).toHaveValue('balanced');
  expect(
    screen.getByText(/featured film is temporarily unavailable/i),
  ).toBeVisible();
  expect(
    screen.getAllByText('This collection is temporarily unavailable.'),
  ).toHaveLength(2);
  fireEvent.change(selector, { target: { value: 'aurora' } });
  expect(selector).toHaveValue('aurora');
  expect(container.querySelector('[data-ambient="aurora"]')).toHaveAttribute(
    'aria-hidden',
    'true',
  );
  expect(container.querySelector('canvas')).toBeNull();
  fireEvent.change(screen.getByRole('combobox', { name: 'Trending Now' }), {
    target: { value: 'empty' },
  });
  expect(
    screen.getAllByText('No films are available in this selection yet.'),
  ).toHaveLength(1);
  expect(
    screen.getAllByText('This collection is temporarily unavailable.'),
  ).toHaveLength(1);
});

it('changes visibility without changing the selected candidate or section states', () => {
  const { container } = render(<HomeUnavailableLab />);
  fireEvent.change(screen.getByLabelText('Hero atmosphere'), {
    target: { value: 'Side Rays' },
  });
  fireEvent.change(screen.getByLabelText('Visibility'), {
    target: { value: 'original' },
  });
  expect(screen.getByLabelText('Hero atmosphere')).toHaveValue('Side Rays');
  expect(screen.getByLabelText('Featured Hero')).toHaveValue('unavailable');
  expect(
    container.querySelector('[data-visibility="original"]'),
  ).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Visibility'), {
    target: { value: 'subtle' },
  });
  expect(
    container.querySelector('[data-visibility="subtle"]'),
  ).toBeInTheDocument();
});

it('applies presets independently and retains the selected effect across hero states', () => {
  render(<HomeUnavailableLab />);
  fireEvent.change(screen.getByLabelText('Hero atmosphere'), {
    target: { value: 'aurora' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'All Available' }));
  expect(screen.getByLabelText('Featured Hero')).toHaveValue('available');
  expect(screen.getByRole('combobox', { name: 'Trending Now' })).toHaveValue(
    'available',
  );
  expect(screen.getByRole('combobox', { name: 'Popular Films' })).toHaveValue(
    'available',
  );
  expect(screen.getByRole('heading', { name: 'Sintel' })).toBeVisible();
  fireEvent.click(
    screen.getByRole('button', { name: 'Hero Unavailable Only' }),
  );
  expect(screen.getByLabelText('Hero atmosphere')).toHaveValue('aurora');
  expect(screen.getByLabelText('Featured Hero')).toHaveValue('unavailable');
  expect(screen.getByRole('combobox', { name: 'Trending Now' })).toHaveValue(
    'available',
  );
  fireEvent.click(
    screen.getByRole('button', { name: 'Collections Unavailable Only' }),
  );
  expect(screen.getByLabelText('Featured Hero')).toHaveValue('available');
  expect(screen.getByRole('combobox', { name: 'Popular Films' })).toHaveValue(
    'unavailable',
  );
});

it('exposes three Silk presentations without changing section states', () => {
  const { container } = render(<HomeUnavailableLab />);
  fireEvent.change(screen.getByLabelText('Hero atmosphere'), {
    target: { value: 'Silk' },
  });
  const presentation = screen.getByLabelText('Silk presentation');
  expect(presentation).toHaveValue('current');
  for (const value of ['official', 'refined', 'current']) {
    fireEvent.change(presentation, { target: { value } });
    expect(
      container.querySelector(`[data-silk="${value}"]`),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Featured Hero')).toHaveValue('unavailable');
  }
});
