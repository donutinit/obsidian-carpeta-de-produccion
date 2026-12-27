import { beforeEach, describe, expect, it, vi } from 'vitest';

// El paquete `obsidian` solo trae tipos: aquí va lo mínimo que usa mover.ts.
const { MarkdownView, TFile, avisos } = vi.hoisted(() => {
  const avisos: string[] = [];
  class TFile {
    constructor(public path: string) {}
  }
  class MarkdownView {
    constructor(
      public file: TFile,
      private modo: 'source' | 'preview',
      public editor: unknown,
    ) {}
    getMode() {
      return this.modo;
    }
  }
  return { MarkdownView, TFile, avisos };
});
vi.mock('obsidian', () => ({
  MarkdownView,
  TFile,
  Notice: class {
    constructor(t: string) {
      avisos.push(t);
    }
  },
}));

import type { App } from 'obsidian';
import { analizar } from '../src/motor';
import { moverEscenaEnNota } from '../src/plugin/mover';

const RUTA = 'Corto/02 - Guion.md';
const GUION = 'INT. UNO - DÍA\n\nAna entra.\n\nEXT. DOS - NOCHE\n\nBeto sale.\n\nINT. TRES - DÍA\n\nFin.\n';

/** Un editor de mentira: guarda su texto, que solo llega al archivo si la nota está abierta para editar. */
function editor(texto: string) {
  const e = {
    texto,
    getValue: () => e.texto,
    offsetToPos: (n: number) => n,
    transaction: ({ changes }: { changes: { from: number; to: number; text: string }[] }) => {
      for (const c of [...changes].sort((a, b) => b.from - a.from)) e.texto = e.texto.slice(0, c.from) + c.text + e.texto.slice(c.to);
    },
  };
  return e;
}

function preparar(vistas: ['source' | 'preview', ReturnType<typeof editor>][]) {
  const f = new TFile(RUTA);
  const disco = { texto: GUION };
  const app = {
    workspace: { getLeavesOfType: () => vistas.map(([modo, ed]) => ({ view: new MarkdownView(f, modo, ed) })) },
    vault: {
      getAbstractFileByPath: (r: string) => (r === RUTA ? f : null),
      process: async (_f: unknown, fn: (t: string) => string) => (disco.texto = fn(disco.texto)),
    },
  };
  return { app: app as unknown as App, disco };
}

const orden = (t: string) => analizar(t).escenas.map((e) => e.locacion);

describe('mover escenas en la nota', () => {
  beforeEach(() => void (avisos.length = 0));

  it('con el guion en vista de lectura escribe el archivo: ahí el editor no guarda', async () => {
    const ed = editor(GUION);
    const { app, disco } = preparar([['preview', ed]]);
    await moverEscenaEnNota(app, RUTA, 2, 0);
    expect(orden(disco.texto)).toEqual(['TRES', 'UNO', 'DOS']);
    expect(ed.texto).toBe(GUION);
  });

  it('abierto en dos pestañas, usa la que se edita', async () => {
    const lectura = editor(GUION);
    const edicion = editor(GUION);
    const { app, disco } = preparar([
      ['preview', lectura],
      ['source', edicion],
    ]);
    await moverEscenaEnNota(app, RUTA, 0, 1);
    expect(orden(edicion.texto)).toEqual(['DOS', 'UNO', 'TRES']);
    expect(lectura.texto).toBe(GUION);
    expect(disco.texto).toBe(GUION);
  });

  it('cerrado, escribe el archivo; si el guion cambió, no mueve nada y avisa', async () => {
    const { app, disco } = preparar([]);
    await moverEscenaEnNota(app, RUTA, 0, 2);
    expect(orden(disco.texto)).toEqual(['DOS', 'TRES', 'UNO']);
    expect(avisos).toEqual([]);
    const antes = disco.texto;
    await moverEscenaEnNota(app, RUTA, { k: 0, encabezado: 'INT. UNO - DÍA' }, 1);
    expect(disco.texto).toBe(antes);
    expect(avisos).toEqual(['El guion cambió mientras arrastrabas; vuelve a intentarlo.']);
  });
});
