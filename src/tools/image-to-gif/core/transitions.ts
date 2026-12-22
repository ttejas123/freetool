/* The list of transitions (the drawing code is in media/transitions.ts). */

export type TransitionGroup = 'Fade' | 'Slide' | 'Wipe' | 'Shape' | 'Motion' | 'Effect';

export const TRANSITIONS = [
  { id: 'fade', name: 'Cross fade', group: 'Fade' },
  { id: 'fade-black', name: 'Through black', group: 'Fade' },
  { id: 'fade-white', name: 'Through white', group: 'Fade' },
  { id: 'blur', name: 'Blur', group: 'Fade' },
  { id: 'slide-left', name: 'Slide left', group: 'Slide' },
  { id: 'slide-right', name: 'Slide right', group: 'Slide' },
  { id: 'slide-up', name: 'Slide up', group: 'Slide' },
  { id: 'slide-down', name: 'Slide down', group: 'Slide' },
  { id: 'push-left', name: 'Push left', group: 'Slide' },
  { id: 'push-up', name: 'Push up', group: 'Slide' },
  { id: 'wipe-left', name: 'Wipe left', group: 'Wipe' },
  { id: 'wipe-right', name: 'Wipe right', group: 'Wipe' },
  { id: 'wipe-up', name: 'Wipe up', group: 'Wipe' },
  { id: 'wipe-down', name: 'Wipe down', group: 'Wipe' },
  { id: 'wipe-diagonal', name: 'Diagonal', group: 'Wipe' },
  { id: 'barn-doors', name: 'Doors', group: 'Wipe' },
  { id: 'clock', name: 'Clock', group: 'Wipe' },
  { id: 'blinds-h', name: 'Blinds', group: 'Wipe' },
  { id: 'blinds-v', name: 'Side blinds', group: 'Wipe' },
  { id: 'circle-open', name: 'Circle open', group: 'Shape' },
  { id: 'circle-close', name: 'Circle close', group: 'Shape' },
  { id: 'diamond', name: 'Diamond', group: 'Shape' },
  { id: 'heart', name: 'Heart', group: 'Shape' },
  { id: 'checker', name: 'Checkers', group: 'Shape' },
  { id: 'zoom-in', name: 'Zoom in', group: 'Motion' },
  { id: 'zoom-out', name: 'Zoom out', group: 'Motion' },
  { id: 'spin', name: 'Spin', group: 'Motion' },
  { id: 'flip', name: 'Flip', group: 'Motion' },
  { id: 'dissolve', name: 'Dissolve', group: 'Effect' },
  { id: 'pixelate', name: 'Pixelate', group: 'Effect' },
  { id: 'glitch', name: 'Glitch', group: 'Effect' },
] as const satisfies readonly { id: string; name: string; group: TransitionGroup }[];

export type TransitionId = (typeof TRANSITIONS)[number]['id'];

export interface Transition {
  kind: TransitionId;
  /** Time added between the two frames. */
  ms: number;
  ease: 'linear' | 'smooth';
}

export const DEFAULT_TRANSITION: Transition = { kind: 'fade', ms: 400, ease: 'smooth' };
export const transitionName = (id: string) => TRANSITIONS.find((t) => t.id === id)?.name ?? id;
