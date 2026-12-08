# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy>=1.26,<3"]
# ///
"""Check retrieval safety and section coverage independently of downloaded weights."""
import importlib.util
from pathlib import Path
import unittest
import numpy as np

spec = importlib.util.spec_from_file_location('music_semantics', Path(__file__).with_name('analyze-music-semantics.py'))
music = importlib.util.module_from_spec(spec)
spec.loader.exec_module(music)

class RetrievalTests(unittest.TestCase):
    def test_cosine_ranking_ignores_magnitude(self):
        vocabulary = [{'id': 'aligned'}, {'id': 'orthogonal'}, {'id': 'opposite'}]
        result = music.rank_styles([100, 0], [[1, 0], [0, 900], [-1, 0]], vocabulary)
        self.assertEqual([r['id'] for r in result], ['aligned', 'orthogonal', 'opposite'])
        np.testing.assert_allclose([r['score'] for r in result], [1, 0, -1])

    def test_candidate_facets_remain_separate(self):
        vocabulary = [{'id': 'a', 'facet': 'style'}, {'id': 'b', 'facet': 'instrumentation'}]
        result = music.facet_candidates([1, 0], np.array([[1, 0], [0, 1]]), vocabulary)
        self.assertEqual(result['style'][0]['id'], 'a')
        self.assertEqual(result['instrumentation'][0]['id'], 'b')

    def test_invalid_embeddings_fail(self):
        for vector in ([0, 0], [float('nan'), 1], [float('inf'), 1]):
            with self.assertRaises(ValueError):
                music.unit(vector)

    def test_sections_do_not_seek_past_short_recording(self):
        self.assertEqual(music.sample_starts(6), [0])
        starts = music.sample_starts(100)
        self.assertEqual(len(starts), 5)
        self.assertLess(starts[0], 10)
        self.assertGreater(starts[-1], 80)
        self.assertTrue(all(0 <= start <= 90 for start in starts))
        with self.assertRaises(ValueError):
            music.sample_starts(0)

if __name__ == '__main__':
    unittest.main()
