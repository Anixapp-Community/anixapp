export interface WatchState {
  releaseId:  string;
  sourceId:   string;
  ep:         number;
  title:      string;
  sourceName: string;
  /** Озвучка / команда — для заголовка вместо имени источника (Kodik и т.п.) */
  dubberName: string;
  dubberId:   string;
}

export interface EpisodeItem {
  position:    number;
  name:        string;
  is_watched?: boolean;
  is_filler?: boolean;
  isFiller?: boolean;
  quality?: number | string;
  max_quality?: number | string;
}

export interface DubberItem {
  id:            number;
  name:          string;
  /** Team icon/avatar URL */
  icon?:         string;
  /** Total episodes in this dub */
  episode_count?: number;
  /** Total view count */
  view_count?:   number;
  /** 0 = dub, 1 = sub (if provided by API) */
  type?:         number;
  is_sub?:       boolean;
  pinned?:       boolean;
  /** 1 = 1080p, 2 = QHD, 3 = 4K */
  quality?:      number;
  max_quality?:  number | string;
}

export interface SourceItem {
  id:   number;
  name: string;
  quality?: number | string;
  max_quality?: number | string;
  episodeQuality?: number;
  availability?: import('./source-availability').SourceAvailability;
}

export type LobbyRole = 'host' | 'mod' | 'member';

export interface LobbyParticipant {
  rttMs?: number;
  sourceState?: 'idle' | 'loading' | 'ready' | 'buffering' | 'error';
  sourceLoadMs?: number;
  id?: string | number | null;
  login: string;
  avatar?: string | null;
  peerId?: string | null;
  isHost?: boolean;
  isMod?: boolean;
  role?: LobbyRole;
  mutedUntil?: number;
  online?: boolean;
  inPlayer?: boolean;
  ready?: boolean;
  typing?: boolean;
  currentTime?: number;
  lagSeconds?: number;
  buffering?: boolean;
  reconnecting?: boolean;
}

export interface ProposalData {
  proposalId:     string;
  proposerLogin:  string;
  playback: { title?: string; ep?: string; sourceName?: string };
  /** unix ms — оставшееся время голосования (для join mid-vote) */
  expiresAt?:     number;
}

export interface LobbyActivityEntry {
  peerId?: string | null;
  type:    string;
  login:   string;
  avatar?: string | null;
}

export interface LobbyChatReaction {
  emoji: string;
  count: number;
  peerIds: string[];
}

export interface LobbyChatMessage {
  reply?: { id: string; login: string; text: string };
  color?: number;
  id: string;
  text: string;
  gifUrl?: string;
  login: string;
  avatar?: string | null;
  profileId?: number | null;
  ts: number;
  peerId?: string | null;
  role?: LobbyRole;
  reactions?: LobbyChatReaction[];
  self?: boolean;
  system?: boolean;
  systemKind?: 'join' | 'leave' | 'host' | 'kick' | 'mute' | 'mod' | 'settings' | 'episode' | 'play' | 'pause' | 'seek';
  deleted?: boolean;
}

export interface NextEpAltDub {
  targetEp:   number;
  dubber:     DubberItem;
  sourceId:   number;
  sourceName: string;
}

export interface PlaybackAlt {
  sourceId:   number;
  sourceName: string;
  dubberId:   number;
  dubberName: string;
  ep:         number;
  sameDubber: boolean;
}

export interface DownloadedEpisodeItem {
  episodePosition: number;
  filePath: string;
  label: string;
  name: string;
  dubberName: string;
  sourceName: string;
  dubberId?: number | null;
  sourceId?: number | null;
}

export type PopoverType      = 'series' | 'dubbing' | 'source' | 'settings' | 'chat' | null;
export type PlayerLoadState  = 'loading' | 'ready' | 'error';
export type VoteState        = 'hidden' | 'vote' | 'waiting' | 'result';
