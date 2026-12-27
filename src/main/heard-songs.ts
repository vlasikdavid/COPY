import { parseSong } from '../shared/text'
import type { Song, SongMatch } from '../shared/types'
import { QuoteIndex } from './quotes'

const SHOWN = 3

/** Шукає пісню за почутими словами тим самим способом, що й вірші. Індекс будується, коли він уперше потрібен. */
export class HeardSongs {
  private built: { songs: Song[]; blocks: string[][]; index: Promise<QuoteIndex> } | null = null

  private get(songs: Song[]): NonNullable<HeardSongs['built']> {
    if (this.built?.songs !== songs) {
      const blocks = songs.map((s) => parseSong(s.text).map((x) => x.text))
      this.built = { songs, blocks, index: QuoteIndex.build(blocks.map((b) => [b])) }
    }
    return this.built!
  }

  async find(songs: Song[], text: string, fresh?: number): Promise<SongMatch[]> {
    const { blocks, index } = this.get(songs)
    const best = new Map<string, SongMatch>()
    for (const h of (await index).find(text, fresh)) {
      const song = songs[h.book]
      if (!best.has(song.id)) best.set(song.id, { songId: song.id, line: blocks[h.book][h.verse - 1].split('\n')[0], score: h.score })
    }
    return [...best.values()].slice(0, SHOWN)
  }
}
