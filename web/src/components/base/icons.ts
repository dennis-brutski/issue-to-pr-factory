// The prototype's icons (I in docs/prototype/cockpit.html): Lucide-style, 24px, stroke 2.
export type IconPart =
  | { el: 'path'; d: string }
  | { el: 'rect'; x: string; y: string; width: string; height: string; rx?: string }
  | { el: 'circle'; cx: string; cy: string; r: string };

export const icons = {
  live: [
    { el: 'path', d: 'M22 12h-4l-3 9L9 3l-3 9H2' },
  ],
  inbox: [
    { el: 'path', d: 'M22 12h-6l-2 3h-4l-2-3H2' },
    { el: 'path', d: 'M5.5 5.1 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.5-6.9A2 2 0 0 0 16.8 4H7.2a2 2 0 0 0-1.7 1.1z' },
  ],
  history: [
    { el: 'path', d: 'M3 12a9 9 0 1 0 3-6.7L3 8' },
    { el: 'path', d: 'M3 3v5h5M12 7v5l4 2' },
  ],
  stats: [
    { el: 'path', d: 'M3 3v18h18' },
    { el: 'path', d: 'M8 17v-5M13 17V8M18 17v-9' },
  ],
  settings: [
    { el: 'path', d: 'M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6' },
  ],
  factory: [
    { el: 'path', d: 'M21 8 12 3 3 8v8l9 5 9-5z' },
    { el: 'path', d: 'M3 8l9 5 9-5M12 13v8' },
  ],
  agent: [
    { el: 'rect', x: '4', y: '8', width: '16', height: '12', rx: '3' },
    { el: 'path', d: 'M12 8V4M9 13v2M15 13v2' },
  ],
  Read: [
    { el: 'path', d: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z' },
    { el: 'path', d: 'M14 2v6h6M8 13h8M8 17h6' },
  ],
  Grep: [
    { el: 'circle', cx: '11', cy: '11', r: '7' },
    { el: 'path', d: 'm21 21-4.3-4.3' },
  ],
  Edit: [
    { el: 'path', d: 'M17 3a2.8 2.8 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5z' },
  ],
  Bash: [
    { el: 'path', d: 'm4 17 6-6-6-6M12 19h8' },
  ],
  Skill: [
    { el: 'path', d: 'M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z' },
  ],
  check: [
    { el: 'path', d: 'M20 6 9 17l-5-5' },
  ],
  x: [
    { el: 'path', d: 'M18 6 6 18M6 6l12 12' },
  ],
  pause: [
    { el: 'rect', x: '6', y: '5', width: '4', height: '14', rx: '1' },
    { el: 'rect', x: '14', y: '5', width: '4', height: '14', rx: '1' },
  ],
  stop: [
    { el: 'rect', x: '6', y: '6', width: '12', height: '12', rx: '1.5' },
  ],
  retry: [
    { el: 'path', d: 'M21 12a9 9 0 1 1-2.6-6.4L21 8' },
    { el: 'path', d: 'M21 3v5h-5' },
  ],
  answer: [
    { el: 'path', d: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z' },
  ],
  branch: [
    { el: 'circle', cx: '6', cy: '6', r: '2' },
    { el: 'circle', cx: '6', cy: '18', r: '2' },
    { el: 'circle', cx: '18', cy: '8', r: '2' },
    { el: 'path', d: 'M6 8v8M18 10c0 4-6 3-10 6' },
  ],
  open: [
    { el: 'path', d: 'M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6' },
  ],
  loop: [
    { el: 'path', d: 'M15 10l5 5-5 5' },
    { el: 'path', d: 'M4 4v7a4 4 0 0 0 4 4h12' },
  ],
  time: [
    { el: 'circle', cx: '12', cy: '12', r: '9' },
    { el: 'path', d: 'M12 7v5l3 2' },
  ],
  warn: [
    { el: 'path', d: 'M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z' },
    { el: 'path', d: 'M12 9v4M12 17h.01' },
  ],
  lock: [
    { el: 'rect', x: '4', y: '11', width: '16', height: '10', rx: '2' },
    { el: 'path', d: 'M8 11V7a4 4 0 0 1 8 0v4' },
  ],
  shield: [
    { el: 'path', d: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z' },
  ],
  qr: [
    { el: 'rect', x: '3', y: '3', width: '7', height: '7' },
    { el: 'rect', x: '14', y: '3', width: '7', height: '7' },
    { el: 'rect', x: '3', y: '14', width: '7', height: '7' },
    { el: 'path', d: 'M14 14h3v3h-3zM20 14v.01M14 20h.01M17 17h4v4' },
  ],
  offline: [
    { el: 'path', d: 'M2 2l20 20M8.5 16.4a5 5 0 0 1 7 0M5 12.9a10 10 0 0 1 5.2-2.8M19 12.9a10 10 0 0 0-2.4-1.7M2 8.8a15 15 0 0 1 4.2-2.6M22 8.8A15 15 0 0 0 10.7 5M12 20h.01' },
  ],
  sun: [
    { el: 'circle', cx: '12', cy: '12', r: '4' },
    { el: 'path', d: 'M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4' },
  ],
  moon: [
    { el: 'path', d: 'M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z' },
  ],
  monitor: [
    { el: 'rect', x: '2', y: '3', width: '20', height: '14', rx: '2' },
    { el: 'path', d: 'M8 21h8M12 17v4' },
  ],
  chevR: [
    { el: 'path', d: 'm9 6 6 6-6 6' },
  ],
  chevD: [
    { el: 'path', d: 'm6 9 6 6 6-6' },
  ],
  back: [
    { el: 'path', d: 'm15 6-6 6 6 6' },
  ],
  hourglass: [
    { el: 'path', d: 'M5 22h14M5 2h14M17 22v-4.2a2 2 0 0 0-.6-1.4L12 12l-4.4 4.4a2 2 0 0 0-.6 1.4V22M7 2v4.2a2 2 0 0 0 .6 1.4L12 12l4.4-4.4a2 2 0 0 0 .6-1.4V2' },
  ],
  copy: [
    { el: 'rect', x: '9', y: '9', width: '12', height: '12', rx: '2' },
    { el: 'path', d: 'M5 15V5a2 2 0 0 1 2-2h10' },
  ],
  tag: [
    { el: 'path', d: 'M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z' },
    { el: 'path', d: 'M7.5 7.5h.01' },
  ],
  eyeoff: [
    { el: 'path', d: 'M2 2l20 20M10.6 6.1A9.8 9.8 0 0 1 12 6c6 0 10 6 10 6a17 17 0 0 1-3 3.5M6.6 6.6A17 17 0 0 0 2 12s4 6 10 6a9.7 9.7 0 0 0 5.4-1.6' },
  ],
} satisfies Record<string, IconPart[]>;

export type IconName = keyof typeof icons;
