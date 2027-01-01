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
# Validate the stack exported by the browser after a full archive restore.
# Legacy evidence directories only contain the two simple cut lists.
multi = folder / 'tracks.otio'
if multi.exists():
    timeline = otio.adapters.read_from_file(str(multi), adapter_name='otio_json')
    video = [track.name for track in timeline.video_tracks()]
    audio = [track.name for track in timeline.audio_tracks()]
    tracks = timeline.metadata['Framecut']['tracks']
    assert video == ['V1', 'V3', 'V2'], video
    assert audio == [lane + ' sound' for lane in video], audio
    assert list(tracks['order']) == ['V2', 'V3', 'V1', 'A1', 'A2']
    assert tracks['names']['V3'] == '인서트' and tracks['names']['A2'] == '대사'
    for track in timeline.tracks:
        clips = list(track.find_clips())
        assert len(clips) == 1 and clips[0].duration().to_frames(30) == 300
        expected = 'B.mp4' if track.name.startswith('V2') else 'A.mp4'
        assert clips[0].media_reference.target_url == expected
    results['stack'] = dict(frames=300, video=video, audio=audio, order=list(tracks['order']))
nested = folder/'nested.otio'
if nested.exists():
    timeline=otio.adapters.read_from_file(str(nested),adapter_name='otio_json')
    assert timeline.duration().to_frames(30)==240
    track=timeline.video_tracks()[0]
    assert len(track)==3
    assert isinstance(track[1],otio.schema.Gap)
    assert track[1].duration().to_frames(30)==30
    placements=[]
    for i in (0,2):
        outer=track[i]
        assert isinstance(outer,otio.schema.Stack)
        inner=outer[0][0]
        assert isinstance(inner,otio.schema.Stack)
        assert inner.available_range().duration.to_frames(30)==120
        assert [t.kind for t in inner]==['Video','Audio']
        for t in inner:
            assert [c.media_reference.target_url for c in t.find_clips()]==['A.mp4','B.mp4']
        placements.append([outer.range_in_parent().start_time.to_frames(30),outer.source_range.start_time.to_frames(30),outer.duration().to_frames(30)])
    assert placements==[[0,0,120],[150,30,90]],placements
    assert track[0].metadata['Framecut']['ref']==track[2].metadata['Framecut']['ref']
    results['nested']=dict(placements=placements,depth=2,frames=240)
print(json.dumps(dict(version=otio.__version__,results=results),indent=2))
