import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { build, transform } from 'esbuild';
import { compile, compileModule } from 'svelte/compiler';

// Exercise the real chat components in Svelte's server renderer. No player, account or network.
const dir = './src/views/Watch/components/fluo-chat';
const bundle = await build({
  stdin: { contents: `
    export { render } from 'svelte/server';
    export * from './src/views/Watch/_useLobby.svelte.ts';
    export * from '${dir}/chat-model.ts';
    export * from '${dir}/chat-actions.ts';
    export * from '${dir}/chat-prefs.ts';
    export { default as Messages } from '${dir}/FluoChatMessages.svelte';
    export { default as Composer } from '${dir}/FluoChatComposer.svelte';
    export { default as UserCard } from '${dir}/FluoChatUserCard.svelte';
    export { default as Participants } from '${dir}/FluoChatParticipants.svelte';
    export { default as Header } from '${dir}/FluoChatHeader.svelte';
    export { default as Emotes } from '${dir}/FluoChatEmotes.svelte';
  `, resolveDir: process.cwd() },
  write: false, bundle: true, format: 'esm', platform: 'node',
  define: { 'import.meta.env': '{}' },
  plugins: [{ name: 'chat-render', setup(builder) {
    builder.onLoad({ filter: /\/utils\/external-link\.ts$/ }, () => ({ contents: 'export const requestOpenExternal = () => {};' }));
    builder.onLoad({ filter: /_useLobby\.svelte\.ts$/ }, async ({ path }) => {
      const script = await transform(await readFile(path, 'utf8'), { loader: 'ts', target: 'esnext' });
      return { contents: compileModule(script.code, { filename: path, generate: 'server' }).js.code };
    });
    builder.onLoad({ filter: /\.svelte$/ }, async ({ path }) => {
      const source = path.endsWith('AppBadges.svelte') ? '' : await readFile(path, 'utf8');
      return { contents: compile(source, { filename: path, generate: 'server' }).js.code };
    });
  } }],
});
const chat = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);
const render = (component, props) => chat.render(component, { props }).body;
const post = (id, patch = {}) => ({ id: String(id), ts: 1_000 + id, peerId: 'p', login: 'Ира', text: 'Привет!', ...patch });
const prefs = chat.DEFAULT_FLUO_CHAT_PREFS;

test('Fluo: grouping requires a stable author and stops at replies, roles, time gaps and events', () => {
  const first = post(1);
  assert.ok(chat.continuesGroup(first, post(2)));
  for (const patch of [{ peerId: 'other' }, { system: true }, { ts: 200_000 }, { ts: 0 }, { reply: {} }, { role: 'host' }]) {
    assert.equal(chat.continuesGroup(first, post(2, patch)), false);
  }
  assert.equal(chat.continuesGroup(post(1, { peerId: null }), post(2, { peerId: null })), false);
  const messages = [first, post(2, { text: '<script>\nВторая строка' }), post(3, { system: true, systemKind: 'play' }), post(4)];
  const html = render(chat.Messages, { messages, allMessages: messages, prefs, roleByPeerId: new Map([['p', 'host']]) });
  assert.equal(html.match(/class="fc-msg__author"/g)?.length, 2);
  assert.equal(html.match(/class="fc-avatar"/g)?.length, 2);
  assert.equal(html.match(/Ведущий/g)?.length, 2);
  assert.match(html, /fc-msg--grouped/);
  assert.match(html, /fc-sys/);
  assert.match(html, /&lt;script/);
  assert.doesNotMatch(html, /<script>/);
});

test('Fluo: initial history, own posts, events, removed and filtered posts never inflate unread', () => {
  const state = new chat.ChatReadState();
  const update = (all, visible = all, following = false) => state.update(all, visible, 'me', following);
  assert.equal(update([post(0)]).count, 0);
  const all = [post(0), post(1, { replay: true }), post(2, { peerId: 'me' }), post(3, { self: true }),
    post(4, { system: true }), post(5, { deleted: true }), post(6), post(7), post(8)];
  const batch = update(all, all.slice(0, -1));
  assert.equal(batch.count, 2);
  assert.equal(batch.first, '6');
  assert.deepEqual(batch.incoming.map(m => m.id), ['6', '7']);
  assert.equal(update(all).count, 2, 'unblocking is not an arrival');
  assert.equal(update(all.filter(m => m.id !== '6')).first, '7');
  const reordered = [post(8), post(7, { reactions: [{ emoji: '🔥', count: 1, peerIds: ['p'] }] })];
  assert.equal(update(reordered).count, 1);
  assert.equal(update(reordered, reordered, true).count, 0);
  assert.equal(update(reordered).count, 0);
});

test('Fluo: unread survives a 250-post rolling window, clearing only when following', () => {
  const state = new chat.ChatReadState();
  const messages = Array.from({ length: 250 }, (_, i) => post(i));
  state.update(messages, messages, null, false);
  const next = [...messages.slice(2), post(250), post(251)];
  assert.equal(state.update(next, next, null, false).count, 2);
  assert.ok(chat.atChatEnd({ scrollTop: 599.4, scrollHeight: 900, clientHeight: 300 }));
  assert.equal(chat.atChatEnd({ scrollTop: 550, scrollHeight: 900, clientHeight: 300 }), false);
  assert.equal(state.update(next, next, null, true).count, 0);
});

test('Fluo: typing refreshes below server TTL, idles, and cancels without duplicate notifications', t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
  const sent = [];
  const signal = chat.createTypingSignal(value => sent.push(value));
  signal.input('  ');
  signal.input('а');
  t.mock.timers.tick(1500);
  signal.input('аб');
  t.mock.timers.tick(600);
  signal.input('абв');
  assert.deepEqual(sent, [true, true]);
  t.mock.timers.tick(2800);
  signal.input('новое');
  signal.stop();
  signal.stop();
  t.mock.timers.tick(4000);
  assert.deepEqual(sent, [true, true, false, true, false]);
  assert.equal(chat.typingLabel(['Ира', 'Миша']), 'Ира и Миша печатают…');
});

test('Fluo: Enter submits or picks a mention, preserving native multiline, IME and Shift+Tab', () => {
  const enter = { key: 'Enter', shiftKey: false, keyCode: 13, isComposing: false };
  assert.equal(chat.composerEnter(enter, false), 'submit');
  assert.equal(chat.composerEnter(enter, true), 'pick');
  assert.equal(chat.composerEnter({ ...enter, key: 'Tab' }, true), 'pick');
  for (const patch of [{ shiftKey: true }, { isComposing: true }, { keyCode: 229 }, { key: 'Tab', shiftKey: true }]) {
    assert.equal(chat.composerEnter({ ...enter, ...patch }, true), null);
    assert.equal(chat.composerEnter({ ...enter, ...patch }, false), null);
  }
});

test('Fluo: native multiline composer, emoji without a provider and one-click invite', () => {
  const html = render(chat.Composer, { value: 'строка\nвторая', typing: 'Ира печатает…' });
  assert.match(html, /<textarea[^>]+maxlength="500"/);
  assert.match(html, /строка\nвторая/);
  assert.match(html, /Ира печатает…/);
  assert.match(html, /Отправить сообщение/);
  assert.match(render(chat.Emotes, { prefs }), /😂/);
  assert.match(render(chat.Header, { roomCode: 'ABCD', roomName: 'Вместе', participantCount: 2 }), /Скопировать приглашение/);
  assert.equal(chat.buildRoomInviteUrl(' ab12 '), 'https://app.anixapp.com/fluo?join=AB12');
});

test('Fluo: replay, deduplication, deletion and room reset use the actual lobby timeline', () => {
  const state = new chat.LobbyState();
  state.setChatHistory([post(1), post(1), post(2)]);
  state.addChat(post(2));
  state.addChat(post(3, { text: 'Через\nстроку' }));
  assert.deepEqual(state.chatMessages.map(m => [m.id, !!m.replay]), [['1', true], ['2', true], ['3', false]]);
  state.setChatReactions('3', [{ emoji: '🔥', count: 1 }, { emoji: '🔥', count: 3 }]);
  assert.equal(state.chatMessages.at(-1).reactions.length, 1);
  assert.equal(state.chatMessages.at(-1).reactions[0].count, 3);
  state.addChat(post(4, { reply: { id: '1', login: 'Guest', text: 'deleted' } }));
  state.deleteChat('1');
  assert.equal(state.chatMessages.at(-1).reply, undefined);
  state.setChatHistory([post(2), post(3)]);
  assert.deepEqual(state.chatMessages.map(m => m.id), ['2', '3']);
  state.setChatHistory([]);
  assert.deepEqual(state.chatMessages, []);
  state.addLogEntry({ type: 'pause', login: 'Guest' });
  state.showChatError('Test');
  state.resetRoom();
  assert.equal(state.chatMessages.length, 0);
  assert.equal(state.activityLog.length, 0);
  assert.equal(state.chatError, null);
});

test('Fluo: cached GIF messages only load supported HTTPS media origins', () => {
  assert.equal(chat.chatGifUrl('https://media3.giphy.com/one.gif'), 'https://media3.giphy.com/one.gif');
  for (const raw of [null, 'not a URL', 'http://giphy.com/a', 'https://giphy.com.invalid/a', 'https://giphy.com@other.invalid/a']) {
    assert.equal(chat.chatGifUrl(raw), undefined);
  }
});

test('Fluo: participants show playback position, lag and network latency independently', () => {
  const member = { login: 'Ира', peerId: 'p', buffering: true, online: true, lagSeconds: 4.1, currentTime: 185, rttMs: 65 };
  const html = render(chat.Participants, { participants: [member], now: 0, mutedPeerIds: {},
    roleByPeerId: new Map([['p', 'member']]), controlMode: 'host', animeSelectMode: 'vote' });
  for (const label of ['Буферизация', '3:05', 'Отстаёт на 4 с', '65 мс', 'Голосование']) assert.ok(html.includes(label), label);
  assert.equal(chat.participantStatus({ ...member, online: false }).delay, '');
  assert.equal(chat.participantStatus({ ...member, inPlayer: false }).position, '');
  assert.equal(chat.participantStatus({ ...member, reconnecting: true }).label, 'Переподключение…');
  assert.equal(chat.participantRole({ ...member, role: 'host' }, 'new-host', new Set()), 'member');
});

test('Fluo: host-only actions never appear for moderators, absent participants or self', () => {
  const action = () => {};
  const base = { target: { peerId: 'p', login: 'Ира', role: 'member' }, now: 0, present: true,
    iAmHost: true, onkick: action, ontransferHost: action, onsetModerator: action, onmute: action };
  assert.match(render(chat.UserCard, base), /Передать права ведущего/);
  const mod = render(chat.UserCard, { ...base, iAmHost: false, iAmMod: true });
  assert.match(mod, /Мут 10м/);
  assert.doesNotMatch(mod, /Исключить|Передать права|Сделать модератором/);
  for (const patch of [{ isSelf: true }, { present: false }, { iAmHost: false }, { target: { ...base.target, role: 'host' } }]) {
    assert.doesNotMatch(render(chat.UserCard, { ...base, ...patch }), /Исключить|Передать права|Модерация/);
  }
});

test('Fluo: the software keyboard resizes only the current player and listeners are released', t => {
  const old = Object.getOwnPropertyDescriptors(globalThis);
  for (const name of ['window', 'document']) {
    Object.defineProperty(globalThis, name, { configurable: true, value: new EventTarget() });
    t.after(() => old[name] ? Object.defineProperty(globalThis, name, old[name]) : delete globalThis[name]);
  }
  const view = window.visualViewport = Object.assign(new EventTarget(), { height: 800, scale: 1, offsetTop: 0 });
  const values = new Map();
  const page = { getBoundingClientRect: () => ({ top: 20 }), style: {
    setProperty: (key, value) => values.set(key, value), removeProperty: key => values.delete(key),
  } };
  const action = chat.fitChatViewport({ closest: () => page });
  assert.equal(values.get('--fc-visible-height'), '780px');
  view.height = 480;
  view.dispatchEvent(new Event('resize'));
  assert.equal(values.get('--fc-visible-height'), '460px');
  action.destroy();
  view.dispatchEvent(new Event('scroll'));
  assert.equal(values.size, 0);
});
