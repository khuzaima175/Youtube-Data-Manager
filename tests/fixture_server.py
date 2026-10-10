"""Local fixture server for browser QA; external accounts are never contacted."""
import os
import sys
from pathlib import Path
from datetime import datetime, timezone, timedelta
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
sys.path.insert(0,str(Path(__file__).parent))
import server
from test_creator_workspace import CHANNELS, FakeDatabase, fixture_rows
server.get_sb=lambda:db
db=FakeDatabase(fixture_rows(datetime.now(timezone.utc)))
now=datetime.now(timezone.utc)
db.rows['snapshots']=[{'channel_id':CHANNELS[0]['id'],'date':(now-timedelta(days=d)).date().isoformat(),'views':90000-d*100,'subscribers':5000-d*5} for d in range(61)]
for key in ['OPENAI_API_KEY','GEMINI_API_KEY']:os.environ[key]=''
server.fetch_recent_videos=lambda yt,cid,n:[dict(v,id=v['video_id'],view_count=v['views'],views_raw=v['views']) for v in db.rows['videos'] if v['channel_id']==cid][:n]
server.fetch_all_videos=lambda yt,cid,max_videos=500,return_metadata=False: {'videos':server.fetch_recent_videos(yt,cid,max_videos),'complete':True} if return_metadata else server.fetch_recent_videos(yt,cid,max_videos)
server.build_yt=lambda:None
server.fetch_full_channel=lambda yt,query=None,channel_id=None:(dict(CHANNELS[1],id=channel_id or 'UC'+'d'*22,name='New tracked channel',subscribers='15K',total_views='300K',avg_views='100',total_videos='20'),None)
server.app.run(host='127.0.0.1',port=5055,debug=False,use_reloader=False)
