/* Minimal ISO/IEC 18004 Byte-Mode QR Code SVG Generator (Versions 1-6, EC Level M) */
window.NQA_QR = (() => {
  const GF_EXP = new Uint8Array(512);
  const GF_LOG = new Uint8Array(256);
  (() => {
    let x = 1;
    for (let i = 0; i < 255; i++) {
      GF_EXP[i] = x;
      GF_LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;
    }
    for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
  })();

  function gfMul(a, b) {
    return a === 0 || b === 0 ? 0 : GF_EXP[GF_LOG[a] + GF_LOG[b]];
  }

  function rsGenerator(degree) {
    let poly = [1];
    for (let i = 0; i < degree; i++) {
      const next = new Array(poly.length + 1).fill(0);
      const factor = GF_EXP[i];
      for (let j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], factor);
      }
      poly = next;
    }
    return poly;
  }

  function rsEncode(data, ecCount) {
    const gen = rsGenerator(ecCount);
    const res = new Uint8Array(data.length + ecCount);
    res.set(data);
    for (let i = 0; i < data.length; i++) {
      const coef = res[i];
      if (coef !== 0) {
        for (let j = 0; j < gen.length; j++) {
          res[i + j] ^= gfMul(gen[j], coef);
        }
      }
    }
    return res.slice(data.length);
  }

  // Versions 1..6 EC Level M: [size, dataBytes, ecBytesPerBlock, numBlocks, alignmentCoords]
  const VERSIONS = [
    null,
    [21, 16, 10, 1, []],
    [25, 28, 16, 1, [6, 18]],
    [29, 44, 26, 1, [6, 22]],
    [33, 64, 18, 2, [6, 26]],
    [37, 86, 24, 2, [6, 30]],
    [41, 108, 16, 4, [6, 34]],
  ];

  function encodeData(text) {
    const bytes = new TextEncoder().encode(String(text));
    let ver = 1;
    while (ver < VERSIONS.length && bytes.length + 2 > VERSIONS[ver][1]) ver++;
    if (ver >= VERSIONS.length) ver = VERSIONS.length - 1;
    const [, dataCap, ecPerBlock, blocks] = VERSIONS[ver];
    const bits = [];
    const pushBits = (val, len) => {
      for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
    };
    pushBits(0b0100, 4); // Byte mode
    pushBits(Math.min(bytes.length, dataCap - 2), 8);
    for (let i = 0; i < Math.min(bytes.length, dataCap - 2); i++) pushBits(bytes[i], 8);
    for (let i = 0; i < 4 && bits.length < dataCap * 8; i++) bits.push(0);
    while (bits.length % 8 !== 0) bits.push(0);
    const codewords = [];
    for (let i = 0; i < bits.length; i += 8) {
      let b = 0;
      for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
      codewords.push(b);
    }
    const pads = [0xec, 0x11];
    let p = 0;
    while (codewords.length < dataCap) {
      codewords.push(pads[p++ % 2]);
    }
    // Split into blocks and interleave
    const blockSize = Math.floor(dataCap / blocks);
    const extra = dataCap % blocks;
    const dataBlocks = [];
    const ecBlocks = [];
    let offset = 0;
    for (let b = 0; b < blocks; b++) {
      const len = blockSize + (b >= blocks - extra ? 1 : 0);
      const slice = codewords.slice(offset, offset + len);
      offset += len;
      dataBlocks.push(slice);
      ecBlocks.push(rsEncode(slice, ecPerBlock));
    }
    const finalBytes = [];
    const maxDataLen = blockSize + (extra > 0 ? 1 : 0);
    for (let i = 0; i < maxDataLen; i++) {
      for (let b = 0; b < blocks; b++) if (i < dataBlocks[b].length) finalBytes.push(dataBlocks[b][i]);
    }
    for (let i = 0; i < ecPerBlock; i++) {
      for (let b = 0; b < blocks; b++) finalBytes.push(ecBlocks[b][i]);
    }
    return { ver, finalBytes };
  }

  function buildMatrix(text) {
    const { ver, finalBytes } = encodeData(text);
    const [size, , , , align] = VERSIONS[ver];
    const grid = Array.from({ length: size }, () => new Int8Array(size)); // 0 empty, 1 white, 2 black
    const reserved = Array.from({ length: size }, () => new Uint8Array(size));

    const setMod = (r, c, black, isRes = true) => {
      if (r < 0 || c < 0 || r >= size || c >= size) return;
      grid[r][c] = black ? 2 : 1;
      if (isRes) reserved[r][c] = 1;
    };

    const drawFinder = (r0, c0) => {
      for (let dr = -1; dr <= 7; dr++) {
        for (let dc = -1; dc <= 7; dc++) {
          const r = r0 + dr, c = c0 + dc;
          if (r < 0 || c < 0 || r >= size || c >= size) continue;
          const inBox = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
          const black = inBox && (dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
          setMod(r, c, black, true);
        }
      }
    };
    drawFinder(0, 0);
    drawFinder(0, size - 7);
    drawFinder(size - 7, 0);

    // Timing patterns
    for (let i = 8; i < size - 8; i++) {
      setMod(6, i, i % 2 === 0, true);
      setMod(i, 6, i % 2 === 0, true);
    }
    // Alignment patterns
    if (align.length === 2) {
      const [a, b] = align;
      for (const r0 of [a, b]) {
        for (const c0 of [a, b]) {
          if (reserved[r0][c0]) continue;
          for (let dr = -2; dr <= 2; dr++) {
            for (let dc = -2; dc <= 2; dc++) {
              setMod(r0 + dr, c0 + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1, true);
            }
          }
        }
      }
    }
    // Reserve format info + dark module
    for (let i = 0; i < 9; i++) {
      if (i !== 6) {
        reserved[8][i] = 1;
        reserved[i][8] = 1;
      }
    }
    for (let i = size - 8; i < size; i++) {
      reserved[8][i] = 1;
      reserved[i][8] = 1;
    }
    setMod(size - 8, 8, true, true);

    // Place data bits with mask 0 ((r + c) % 2 === 0)
    let bitIdx = 0;
    const totalBits = finalBytes.length * 8;
    let up = true;
    for (let col = size - 1; col > 0; col -= 2) {
      if (col === 6) col--;
      for (let i = 0; i < size; i++) {
        const r = up ? size - 1 - i : i;
        for (let dc = 0; dc < 2; dc++) {
          const c = col - dc;
          if (reserved[r][c]) continue;
          let bit = 0;
          if (bitIdx < totalBits) {
            bit = (finalBytes[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1;
            bitIdx++;
          }
          const masked = bit ^ ((r + c) % 2 === 0 ? 1 : 0);
          grid[r][c] = masked ? 2 : 1;
        }
      }
      up = !up;
    }

    // Format info for EC Level M (00) + Mask 0 (000) -> 15-bit BCH(15,5) with 101010000010010 mask
    // Precomputed for M + Mask 0: 0b101010000010010 (0x5412)
    const fmt = 0x5412;
    const fmtBits = Array.from({ length: 15 }, (_, i) => (fmt >> (14 - i)) & 1);
    const coords1 = [[8,0],[8,1],[8,2],[8,3],[8,4],[8,5],[8,7],[8,8],[7,8],[5,8],[4,8],[3,8],[2,8],[1,8],[0,8]];
    const coords2 = [[size-1,8],[size-2,8],[size-3,8],[size-4,8],[size-5,8],[size-6,8],[size-7,8],[8,size-8],[8,size-7],[8,size-6],[8,size-5],[8,size-4],[8,size-3],[8,size-2],[8,size-1]];
    for (let i = 0; i < 15; i++) {
      grid[coords1[i][0]][coords1[i][1]] = fmtBits[i] ? 2 : 1;
      grid[coords2[i][0]][coords2[i][1]] = fmtBits[i] ? 2 : 1;
    }
    return grid;
  }

  function renderSvg(text, { sizePx = 112, fg = '#064E3B', bg = '#FFFFFF', label = 'Verification QR' } = {}) {
    const grid = buildMatrix(text);
    const n = grid.length;
    const quiet = 2;
    const total = n + quiet * 2;
    let paths = '';
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (grid[r][c] === 2) {
          paths += `M${c + quiet},${r + quiet}h1v1h-1z`;
        }
      }
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${sizePx}" height="${sizePx}" viewBox="0 0 ${total} ${total}" role="img" aria-label="${label}" shape-rendering="crispEdges"><rect width="${total}" height="${total}" fill="${bg}"/><path d="${paths}" fill="${fg}"/></svg>`;
  }

  return { renderSvg };
})();
