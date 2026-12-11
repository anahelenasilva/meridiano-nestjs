class YTNode {
  static readonly type: string = 'YTNode';
  readonly type: string;

  constructor(_data: Record<string, unknown> = {}) {
    this.type = (this.constructor as typeof YTNode).type;
  }

  is(...types: { type: string }[]): boolean {
    return types.some((type) => this.type === type.type);
  }
}

const nodeClass = (type: string) =>
  class extends YTNode {
    static readonly type = type;
  };

export const YTNodes = {
  TranscriptSegment: nodeClass('TranscriptSegment'),
  TranscriptSectionHeader: nodeClass('TranscriptSectionHeader'),
  Video: nodeClass('Video'),
  ReelItem: nodeClass('ReelItem'),
  ShortsLockupView: nodeClass('ShortsLockupView'),
};

export class Innertube {
  static create() {
    return Promise.resolve(new Innertube());
  }

  getChannel(_channelId: string) {
    return Promise.resolve({
      getVideos: () => Promise.resolve({ videos: [] }),
    });
  }

  getInfo(_videoId: string) {
    return Promise.resolve({
      getTranscript: () =>
        Promise.resolve({
          transcript: {
            content: {
              body: {
                initial_segments: [],
              },
            },
          },
        }),
    });
  }
}
