// Keeps the shelf field (see shaders/shore.ts) in step with the world's heightmap.

import { FULLSCREEN_VS, type GL, Program, type Target, bindTarget, createTarget, createTexture, drawFullscreen } from './gl';
import { SHELF_CELL, SHELF_DEPTH, SHELF_FS } from './shaders/shore';

export class ShelfField {
  /** One byte per cell of SHELF_CELL blocks: 0 at the shore and on land, 255 where the sea is SHELF_DEPTH deep or deeper. */
  readonly texture: WebGLTexture;
  private readonly target: Target;
  private readonly program: Program;

  constructor(private readonly gl: GL, private readonly sx: number, private readonly sz: number, private readonly sea: number) {
    const width = Math.ceil(sx / SHELF_CELL);
    const height = Math.ceil(sz / SHELF_CELL);
    this.texture = createTexture(gl, { width, height, internalFormat: gl.R8, format: gl.RED, type: gl.UNSIGNED_BYTE });
    this.target = createTarget(gl, width, height, [this.texture]);
    this.program = new Program(gl, 'shelf', FULLSCREEN_VS, SHELF_FS, { SHELF_DEPTH });
  }

  /** Redraw the field from the heightmap. Leaves depth testing, culling and blending off, and its own target bound. */
  bake(heights: WebGLTexture): void {
    const gl = this.gl;
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.BLEND);
    bindTarget(gl, this.target);
    this.program.use().tex('uHeightTex', 0, gl.TEXTURE_2D, heights).f2('uSize', this.sx, this.sz).f('uSea', this.sea);
    drawFullscreen(gl);
  }
}
