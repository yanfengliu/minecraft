import { describe, expect, it } from 'vitest';
import { animalModel } from './models';

describe('animal models', () => {
  it('draws the male of a kind from the lowest bit of its looks: antlers, a green head, long horns', () => {
    for (let look = 0; look < 16; look += 2) {
      const doe = animalModel('deer', look);
      const stag = animalModel('deer', look + 1);
      expect(stag.parts.length).toBeGreaterThan(doe.parts.length);
      expect(stag.height).toBeGreaterThan(doe.height);
      const nanny = animalModel('ibex', look);
      const billy = animalModel('ibex', look + 1);
      expect(billy.parts.length).toBeGreaterThan(nanny.parts.length);
      expect(billy.height).toBeGreaterThan(nanny.height);
      // The head is the second colour of a bird's palette.
      expect(animalModel('duck', look + 1).palette[1]).not.toEqual(animalModel('duck', look).palette[1]);
    }
  });
});
