/**
 * A binary min-heap of node numbers keyed by a cost. There is no
 * decrease-key: a node whose cost improves is pushed again, and the caller
 * skips the stale copy when it comes out.
 */
export class MinHeap {
  size = 0;
  private node: Int32Array;
  private f: Float64Array;

  constructor(capacity = 512) {
    this.node = new Int32Array(capacity);
    this.f = new Float64Array(capacity);
  }

  clear(): void {
    this.size = 0;
  }

  push(node: number, f: number): void {
    if (this.size >= this.node.length) {
      const nodes = new Int32Array(this.node.length * 2);
      const fs = new Float64Array(this.node.length * 2);
      nodes.set(this.node);
      fs.set(this.f);
      this.node = nodes;
      this.f = fs;
    }
    const heapNode = this.node;
    const heapF = this.f;
    let i = this.size++;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if ((heapF[parent] as number) <= f) break;
      heapNode[i] = heapNode[parent] as number;
      heapF[i] = heapF[parent] as number;
      i = parent;
    }
    heapNode[i] = node;
    heapF[i] = f;
  }

  /** The node with the least cost. Only valid while `size` is above zero. */
  pop(): number {
    const heapNode = this.node;
    const heapF = this.f;
    const top = heapNode[0] as number;
    const size = --this.size;
    if (size > 0) {
      const node = heapNode[size] as number;
      const f = heapF[size] as number;
      let i = 0;
      for (;;) {
        let child = i * 2 + 1;
        if (child >= size) break;
        if (child + 1 < size && (heapF[child + 1] as number) < (heapF[child] as number)) child++;
        if ((heapF[child] as number) >= f) break;
        heapNode[i] = heapNode[child] as number;
        heapF[i] = heapF[child] as number;
        i = child;
      }
      heapNode[i] = node;
      heapF[i] = f;
    }
    return top;
  }
}
