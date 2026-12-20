import { RobotAccessory } from '../types';

export type WearableAccessory = Exclude<RobotAccessory, 'none'>;

export const WEARABLE_ACCESSORIES: WearableAccessory[] = [
  'glasses',
  'headset',
  'halo',
  'helmet',
  'bowtie',
];

const WEARABLE_SET = new Set<string>(WEARABLE_ACCESSORIES);

export function normalizeAccessories(
  single?: RobotAccessory | null,
  list?: RobotAccessory[] | null
): WearableAccessory[] {
  const result: WearableAccessory[] = [];
  if (Array.isArray(list)) {
    for (const item of list) {
      if (WEARABLE_SET.has(item) && !result.includes(item as WearableAccessory)) {
        result.push(item as WearableAccessory);
      }
    }
    return result;
  }
  if (single && WEARABLE_SET.has(single)) {
    result.push(single as WearableAccessory);
  }
  return result;
}

export function toggleAccessory(
  current: WearableAccessory[],
  item: RobotAccessory
): WearableAccessory[] {
  if (item === 'none') return [];
  const clean = current.filter((a) => WEARABLE_SET.has(a));
  if (clean.includes(item)) {
    return clean.filter((a) => a !== item);
  }
  return [...clean, item];
}

export function wearAllAccessories(): WearableAccessory[] {
  return [...WEARABLE_ACCESSORIES];
}

export function clearAllAccessories(): WearableAccessory[] {
  return [];
}

/**
 * Returns the legacy single `accessory` field synced with the multi-select array
 * so older rules/components always stay consistent.
 */
export function primaryAccessoryFromList(list: WearableAccessory[]): RobotAccessory {
  if (list.length === 0) return 'none';
  return list[list.length - 1];
}

export function hasAccessory(
  item: WearableAccessory,
  single?: RobotAccessory | null,
  list?: RobotAccessory[] | null
): boolean {
  return normalizeAccessories(single, list).includes(item);
}

export function formatAccessoriesArabic(
  single?: RobotAccessory | null,
  list?: RobotAccessory[] | null
): string {
  const items = normalizeAccessories(single, list);
  if (items.length === 0) return 'بدون إكسسوارات';
  if (items.length === WEARABLE_ACCESSORIES.length) return 'كل الإكسسوارات معاً';
  const labels: Record<WearableAccessory, string> = {
    glasses: 'نظارة ذكية',
    headset: 'سماعة رأس',
    halo: 'هالة ضوئية',
    helmet: 'خوذة مهندس',
    bowtie: 'فيونكة أنيقة',
  };
  return items.map((i) => labels[i]).join(' + ');
}
