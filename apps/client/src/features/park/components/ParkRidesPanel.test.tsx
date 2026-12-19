import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { ParkRideTrainingView, ParkRidesResponse } from '@dino-park/shared';
import ParkRidesPanel from './ParkRidesPanel';

const train = vi.fn();
vi.mock('@/api/queries/parkRides', () => ({
  useTrainParkRide: () => ({ mutate: train, isPending: false }),
  useUpdateParkRide: () => ({ mutate: vi.fn(), isPending: false }),
}));

function panel(
  status: ParkRideTrainingView['status'],
  route?: NonNullable<ParkRidesResponse['venues'][number]['walkingRoute']>,
) {
  const data: ParkRidesResponse = {
    leaderId: 'mateo',
    parkLevel: 10,
    interestedPerHour: 36,
    gold: 600,
    venueLimit: 2,
    nextVenueLevel: 15,
    constructionGold: 600,
    constructionSeconds: 60,
    rideSeconds: 30,
    restSeconds: 30,
    totalRiders: 0,
    totalGold: 0,
    dinosaurs: [
      {
        id: 'para',
        speciesId: 'parasaurolophus',
        speciesName: '파라',
        name: '파라',
        ticketGold: 10,
        unavailableReason: null,
      },
      {
        id: 'second',
        speciesId: 'camptosaurus',
        speciesName: '캄프토사우루스',
        name: '캄프',
        ticketGold: 15,
        unavailableReason: status === 'completed' ? null : '훈련 필요',
        training: {
          status,
          unlockLevel: 10,
          seconds: 1800,
          remainingSeconds: 1200,
          gold: 300,
          reason: status === 'paused' ? '급식 필요' : null,
        },
      },
    ],
    venues: route
      ? [
          {
            id: 'venue',
            buildingId: 'ride',
            dinosaurId: 'para',
            dinosaurName: '파라',
            speciesId: 'parasaurolophus',
            speciesName: '파라',
            positionX: 3,
            positionY: 4,
            status: 'ACTIVE',
            enabled: true,
            unavailableReason: null,
            completesAt: null,
            nextAvailableAt: null,
            currentRideEndsAt: null,
            totalRiders: 0,
            totalGold: 0,
            ticketGold: 10,
            walkingRoute: route,
          },
        ]
      : [],
  };
  return (
    <ParkRidesPanel
      data={data}
      buildingId={route && 'ride'}
      builderAvailable
      onRetry={vi.fn()}
      onClose={vi.fn()}
      onInspect={vi.fn()}
      onBuild={vi.fn()}
    />
  );
}

it('only offers certified individuals and previews income after operating costs', () => {
  const view = render(panel('available'));
  expect(screen.getByText(/20명 중 1명/)).toBeInTheDocument();
  expect(screen.getByText(/0→36명, \+216골드/)).toBeInTheDocument();
  expect(screen.queryByRole('option', { name: /캄프 · 수입/ })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /30분 훈련/ }));
  expect(train).toHaveBeenCalledWith('second', expect.anything());
  view.rerender(panel('paused'));
  expect(screen.getByText(/일시 정지 · 20분/)).toBeInTheDocument();
  expect(screen.getByText(/급식 필요/)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /30분 훈련/ })).toBeNull();
  view.rerender(panel('completed'));
  fireEvent.change(screen.getByRole('combobox', { name: /공룡 선택/ }), {
    target: { value: 'second' },
  });
  expect(screen.getByText(/0→36명, \+324골드/)).toBeInTheDocument();
});

it('explains a blocked first exhibit route and updates the estimate when the walk shortens', () => {
  const far = { shortest: 125, visit: 110, feasible: 0, total: 5 };
  const view = render(panel('completed', far));
  expect(screen.getByText(/최소 125초.*110초.*정문 쪽/)).toBeVisible();
  view.rerender(panel('completed', { ...far, shortest: 105, feasible: 1 }));
  expect(screen.getByText(/첫 전시 1\/5곳.*105초/)).toBeVisible();
  view.rerender(panel('completed', { ...far, shortest: null, total: 0 }));
  expect(screen.getByText(/직접 관리 설정/)).toBeVisible();
});
