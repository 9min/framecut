"""Verify the two exported timelines with the independent OpenTimelineIO readers."""
from pathlib import Path
import sys
import json
import opentimelineio as otio

folder = Path(sys.argv[1])
results = {}
for ext, adapter in [('otio','otio_json'),('edl','cmx_3600')]:
    options = {'rate':30} if ext=='edl' else {}
    timeline = otio.adapters.read_from_file(str(folder / ('cuts.'+ext)), adapter_name=adapter, **options)
    track = timeline.video_tracks()[0]
    cuts = [[int(c.range_in_parent().start_time.value),int(c.source_range.start_time.value),int(c.duration().value)] for c in track.find_clips()]
    assert cuts == [[0,0,90],[90,150,150],[240,0,300]], cuts
    assert timeline.duration().to_frames(30)==540
    if ext=='otio':
        assert len(timeline.audio_tracks())==1
        assert timeline.tracks.markers[0].marked_range.start_time.value==180
    results[ext]=dict(frames=540, cuts=cuts, adapter=adapter)
print(json.dumps(dict(version=otio.__version__,results=results),indent=2))
