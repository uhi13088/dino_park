import { FEEDING_GOLD_COST, type ResourcesResponse } from '@dino-park/shared';
import { useFeedDinosaur } from '@/api/queries';
import type { useParkHarvest } from '@/features/park/components/useParkHarvest';

/** The label and the submitted action must agree even if a keeper uses the last meal. */
export function useDinosaurFeeding(
  resources: ResourcesResponse | undefined,
  harvest: ReturnType<typeof useParkHarvest>,
  freeStarterFeed = false,
  loan = 0,
) {
  const feed = useFeedDinosaur();
  const stockOnly = (resources?.feed?.amount ?? 0) > 0;
  const job =
    !stockOnly && !freeStarterFeed
      ? resources?.facilities.find(
          ({ recipe, job }) => recipe.material === 'feed' && job?.ready && !job.claimBlocked,
        )?.job
      : undefined;
  const paid = !job && !stockOnly && !freeStarterFeed;
  const bankPayment = paid ? loan : 0;
  const gold = paid ? FEEDING_GOLD_COST - bankPayment : 0;
  function label() {
    if (stockOnly) return '먹이 주기 · 사료 1개';
    if (freeStarterFeed) return '먹이 주기 · 무료';
    if (job) return `사료 ${job.quantity}개 수확`;
    if (bankPayment) return '먹이 주기 · 복구 대출';
    return `먹이 주기 · ${gold}골드`;
  }
  async function submit(id: string, button: HTMLButtonElement, onFed?: () => void) {
    if (job) return harvest.collect(job, 'feed', button.getBoundingClientRect());
    await feed.mutateAsync(stockOnly ? { id, stockOnly: true } : id, { onSuccess: onFed });
  }
  return {
    label: label(),
    gold,
    bankPayment,
    isPending: feed.isPending || harvest.isPending,
    data: feed.data,
    submit,
  };
}
