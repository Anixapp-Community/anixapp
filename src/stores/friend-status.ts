import { writable } from 'svelte/store';

/**
 * Статус дружбы по id пользователя (`friend_status` из API: 0 — нет, 1 — заявка, 2 — друзья).
 * Общий для карточки автора в ленте, панели профиля и списка друзей: действие
 * в одном месте сразу обновляет кнопки во всех остальных.
 */
export const friendStatusById = writable<Record<number, number | null>>({});

export function setFriendStatus(userId: number, status: number | null | undefined): void {
  const id = Number(userId);
  if (!(id > 0)) return;
  friendStatusById.update((map) => ({ ...map, [id]: status ?? null }));
}
