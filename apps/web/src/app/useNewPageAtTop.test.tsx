import { act, render } from '@testing-library/react';
import { createMemoryRouter, Outlet, RouterProvider } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { useNewPageAtTop } from './useNewPageAtTop';

function Shell() {
  useNewPageAtTop();
  return <Outlet />;
}

function setUp() {
  const router = createMemoryRouter(
    [
      {
        element: <Shell />,
        children: [
          { path: '/', element: null },
          { path: '/cash-flow', element: null },
        ],
      },
    ],
    { initialEntries: ['/cash-flow'] },
  );
  render(<RouterProvider router={router} />);
  const scrollTo = vi.spyOn(window, 'scrollTo');
  return { router, scrollTo };
}

describe('a new page', () => {
  it('starts at its top', async () => {
    const { router, scrollTo } = setUp();
    await act(() => router.navigate('/'));
    expect(scrollTo).toHaveBeenCalledWith(0, 0);
  });

  it('keeps the position on back and forward, on a link to a section, and on new filters', async () => {
    const { router, scrollTo } = setUp();
    await act(() => router.navigate('/cash-flow?range=90d'));
    await act(() => router.navigate('/cash-flow#upcoming'));
    await act(() => router.navigate(-1));
    expect(scrollTo).not.toHaveBeenCalled();
  });
});
