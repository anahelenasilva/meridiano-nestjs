import { AddressInfo } from 'node:net';
import OpenAI from 'openai';
import { WebSocket, WebSocketServer } from 'ws';

export type RealtimeRequest = {
  url: string;
  authorization: string | undefined;
  event: Record<string, unknown>;
};

export type FakeRealtimeServer = {
  // An SDK client whose baseURL points at the fake server.
  client: OpenAI;
  requests: RealtimeRequest[];
  close: () => Promise<void>;
};

/**
 * Starts a local WebSocket server that stands in for the OpenAI Realtime API.
 * Each client event is recorded in `requests`, then `reply` answers it.
 * `handshakeStatus` rejects the upgrade with that HTTP status instead.
 */
export async function startFakeRealtimeServer(
  reply: (socket: WebSocket) => void,
  handshakeStatus?: number,
): Promise<FakeRealtimeServer> {
  const server = new WebSocketServer({
    port: 0,
    verifyClient: (_info, done) =>
      handshakeStatus ? done(false, handshakeStatus) : done(true),
  });
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const requests: RealtimeRequest[] = [];

  server.on('connection', (socket, request) => {
    socket.on('message', (data) => {
      requests.push({
        url: request.url ?? '',
        authorization: request.headers.authorization,
        event: JSON.parse(
          (Array.isArray(data)
            ? Buffer.concat(data)
            : Buffer.from(new Uint8Array(data))
          ).toString(),
        ) as Record<string, unknown>,
      });
      reply(socket);
    });
  });

  const { port } = server.address() as AddressInfo;
  return {
    client: new OpenAI({
      apiKey: 'test-key',
      baseURL: `http://127.0.0.1:${port}/v1`,
    }),
    requests,
    close: () =>
      new Promise<void>((resolve) => {
        server.clients.forEach((socket) => socket.terminate());
        server.close(() => resolve());
      }),
  };
}

/** One second of a 440 Hz tone as 24 kHz mono PCM16. */
export const TONE_PCM = (() => {
  const pcm = Buffer.alloc(24000 * 2);
  for (let i = 0; i < 24000; i++) {
    pcm.writeInt16LE(
      Math.round(8000 * Math.sin((2 * Math.PI * 440 * i) / 24000)),
      i * 2,
    );
  }
  return pcm;
})();

export const sendEvent = (socket: WebSocket, event: object) =>
  socket.send(JSON.stringify(event));

/** Replies the way a successful Realtime response does: audio, then done. */
export const speakTone = (socket: WebSocket) => {
  sendEvent(socket, {
    type: 'response.output_audio.delta',
    delta: TONE_PCM.toString('base64'),
  });
  sendEvent(socket, {
    type: 'response.done',
    response: { status: 'completed', status_details: null },
  });
};
