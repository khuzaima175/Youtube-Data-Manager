"""Offline business and API regressions for the creator workspace.
Run: python -m unittest discover -s tests -p 'test_creator_workspace.py' -v
"""
from datetime import datetime, timezone, timedelta
import math
import unittest
import os
from unittest.mock import patch, Mock
from intelligence import analyze_topics, normalize_video, opportunity_metrics, review_title
import server

NOW = datetime(2026, 10, 10, 12, tzinfo=timezone.utc)
CHANNELS = [dict(id='UC'+'a'*22,name='Engineering Notes',is_primary=True,subscribers_raw=5000,total_views_raw=90000),
            dict(id='UC'+'b'*22,name='Workshop Journal',is_primary=False,subscribers_raw=15000,total_views_raw=300000),
            dict(id='UC'+'c'*22,name='Design Bench',is_primary=False,subscribers_raw=12000,total_views_raw=220000)]


def fixture_rows(now=NOW):
    rows=[]
    index=0
    for ch in CHANNELS:
        for i in range(20):
            index+=1
            title='Workshop maintenance notes' if i<14 else ('Precision machining setup mistakes' if not ch['is_primary'] else 'Design workflow organization')
            rows.append(dict(video_id=f'v{index:010d}',channel_id=ch['id'],title=title,
                             published_at=(now-timedelta(days=20+i)).isoformat(),views=100 if i<14 else 500,
                             is_short=False))
    return rows


class FakeDatabase:
    def __init__(self,rows=None):
        self.rows={'videos':fixture_rows() if rows is None else rows,'channels':[dict(c) for c in CHANNELS],
                   'creator_ideas':[], 'topic_metrics':[], 'snapshots':[]}
    def table(self,name): return FakeQuery(self,name)


class FakeQuery:
    def __init__(self,db,name): self.db=db;self.name=name;self.filters=[];self.slice=None;self.payload=None;self.operation='read';self.limit_n=None
    def select(self,*a): return self
    def order(self,*a,**kw): return self
    def range(self,a,b): self.slice=(a,b+1);return self
    def eq(self,k,v): self.filters.append(lambda r:r.get(k)==v);return self
    def neq(self,k,v): self.filters.append(lambda r:r.get(k)!=v);return self
    def limit(self,n): self.limit_n=n;return self
    def upsert(self,payload,**kw): self.payload=payload;self.operation='upsert';return self
    def insert(self,payload): self.payload=payload;self.operation='insert';return self
    def update(self,payload): self.payload=payload;self.operation='update';return self
    def delete(self): self.operation='delete';return self
    def execute(self):
        rows=self.db.rows.setdefault(self.name,[])
        chosen=[r for r in rows if all(f(r) for f in self.filters)]
        if self.operation=='insert':
            rows.append(dict(self.payload));chosen=rows
        elif self.operation=='upsert':
            for row in self.payload if isinstance(self.payload,list) else [self.payload]:
                key={'creator_ideas':('workspace_key','id'),'videos':('video_id',),'channels':('id',),'snapshots':('channel_id','date')}.get(self.name,('topic_key',))
                existing=next((r for r in rows if all(r.get(k)==row.get(k) for k in key)),None)
                if existing:existing.update(row)
                else:rows.append(dict(row))
            chosen=rows
        elif self.operation=='update':
            for row in chosen:row.update(self.payload)
        elif self.operation=='delete': self.db.rows[self.name]=[r for r in rows if r not in chosen]
        if self.slice:chosen=chosen[self.slice[0]:self.slice[1]]
        if self.limit_n is not None:chosen=chosen[:self.limit_n]
        return type('Result',(),{'data':chosen})()


class IntelligenceTests(unittest.TestCase):
    def test_single_video_repeated_words_do_not_become_multiple_observations(self):
        rows=fixture_rows()
        for v in rows:v['title']='Unrelated history'
        rows[-1]['title']='Lithography lithography lithography'
        result=analyze_topics(CHANNELS,rows,now=NOW)
        self.assertFalse(any(t['topic']=='lithography' for t in result['topics']))
    def test_role_format_and_unique_channel_counts(self):
        rows=fixture_rows();duplicate=dict(rows[-1]);rows.append(duplicate)
        rows.append(dict(rows[-1],video_id='short000001',is_short=True,views=100000000))
        result=analyze_topics(CHANNELS,rows,now=NOW)
        t=next(t for t in result['topics'] if 'machining' in t['topic'])
        self.assertEqual(t['competitor_video_count'],12)
        self.assertEqual(t['competitor_channel_count'],2)
        self.assertTrue(t['eligible'])
        self.assertEqual(t['creator_coverage']['status'],'not_found')
        self.assertFalse(t['creator_coverage']['complete'])
    def test_missing_primary_and_missing_baselines_are_not_personal_opportunities(self):
        channels=[dict(c,is_primary=False) for c in CHANNELS]
        result=analyze_topics(channels,fixture_rows(),now=NOW)
        self.assertTrue(all(t['creator_coverage']['status']=='unknown' for t in result['topics']))
        tiny=fixture_rows()[-2:]
        result=analyze_topics(CHANNELS,tiny,now=NOW)
        self.assertTrue(all(not t['eligible'] and t['performance']['value'] is None for t in result['topics']))
    def test_invalid_views_and_future_dates_do_not_create_nonfinite_metrics(self):
        row=dict(fixture_rows()[0],views=math.inf)
        self.assertIsNone(normalize_video(row)['view_count'])
        future=dict(row,video_id='future00001',published_at=(NOW+timedelta(days=1)).isoformat())
        result=analyze_topics(CHANNELS,[future],now=NOW)
        self.assertEqual(result['catalog']['video_count'],0)
    def test_short_format_does_not_use_longform_baselines(self):
        rows=fixture_rows()
        rows.extend(dict(v,video_id='s'+v['video_id'][1:],is_short=True,views=10 if v['views']==100 else 50) for v in list(rows))
        result=analyze_topics(CHANNELS,rows,now=NOW,format_filter='shorts')
        self.assertEqual(result['baselines'][CHANNELS[1]['id']]['median'],10)
    def test_title_review_never_claims_predicted_click_rate(self):
        result=review_title('Machining machining machining guide','machining')
        self.assertIsNone(result['predicted_ctr'])
        self.assertTrue(any(c['key']=='readability' and c['status']=='review' for c in result['checks']))
        self.assertEqual(result['score_kind'],'editorial heuristic')


class RouteTests(unittest.TestCase):
    def setUp(self):
        server._synced_videos_cache.clear()
        server._video_cache.clear()
        server._full_cache.clear()
        self.db=FakeDatabase(fixture_rows(datetime.now(timezone.utc)))
        self.sb=patch.object(server,'get_sb',return_value=self.db);self.sb.start()
        self.client=server.app.test_client()
        self.addCleanup(self.sb.stop)
        self.addCleanup(server._synced_videos_cache.clear)
        self.addCleanup(server._video_cache.clear)
        self.addCleanup(server._full_cache.clear)
    def test_canonical_api_and_recalculation_agree(self):
        result=self.client.get('/api/intelligence/topics').get_json()
        response=self.client.post('/api/recalculate-topic-metrics')
        self.assertEqual(response.status_code,200)
        persisted={t['topic_key']:t for t in self.db.rows['topic_metrics']}
        for t in result['topics']:
            if t['metrics']:
                self.assertEqual(persisted[t['topic']]['blue_ocean_score'],t['metrics']['blue_ocean_score'])
                self.assertEqual(persisted[t['topic']]['shrunken_rpi'],t['metrics']['shrunken_rpi'])
    def test_pagination_reads_beyond_one_database_page(self):
        self.db.rows['videos']=[dict(fixture_rows()[0],video_id=str(i)) for i in range(1001)]
        rows,complete=server.read_video_catalog()
        self.assertEqual(len(rows),1001);self.assertTrue(complete)
    def test_baseline_contract_is_numeric_with_metadata(self):
        response=self.client.get('/api/channel-baselines').get_json()
        self.assertEqual(response['baselines'][CHANNELS[0]['id']]['median'],100)
        self.assertEqual(response['baselines'][CHANNELS[0]['id']]['count'],20)
    def test_deep_scan_uses_200_video_pagination_and_reports_actual_coverage(self):
        server._full_cache.clear()
        with patch.object(server,'build_yt',return_value=object()),patch.object(server,'fetch_all_videos',return_value={'videos':fixture_rows()[:35],'complete':True}) as fetch:
            response=self.client.get('/api/channels/'+CHANNELS[0]['id']+'/videos?max=200')
            self.assertEqual(response.status_code,200);self.assertEqual(len(response.get_json()),35)
            self.assertEqual(fetch.call_args.kwargs['max_videos'],200)
            self.assertEqual(response.headers['X-Catalog-Complete'],'true')
        server._full_cache.clear()
    def test_bad_counts_and_analysis_requests_return_validation_errors(self):
        self.assertEqual(self.client.get('/api/channels/c/videos?max=nope').status_code,400)
        self.assertEqual(self.client.post('/api/intelligence/topics',json={'videos':'bad'}).status_code,400)
        self.assertEqual(self.client.get('/api/intelligence/topics?format=bad').status_code,400)
    def test_plan_is_scoped_to_a_private_workspace_and_validated(self):
        key={'X-Creator-Workspace':'a'*40};other={'X-Creator-Workspace':'b'*40}
        idea={'id':'test-1','title':'My original brief','stage':'idea'}
        self.assertEqual(self.client.post('/api/creator/ideas',headers=key,json={'idea':idea}).status_code,200)
        self.assertEqual(self.client.get('/api/creator/ideas',headers=key).get_json()['ideas'],[idea])
        self.assertEqual(self.client.get('/api/creator/ideas',headers=other).get_json()['ideas'],[])
        self.assertEqual(self.client.get('/api/creator/ideas').status_code,400)
        self.assertEqual(self.client.post('/api/creator/ideas',headers=key,json={'idea':dict(idea,stage='unknown')}).status_code,400)
        self.client.delete('/api/creator/ideas/test-1',headers=other)
        self.assertEqual(len(self.db.rows['creator_ideas']),1)
    def test_connection_failure_is_not_an_empty_success(self):
        with patch.object(server,'get_sb',side_effect=RuntimeError('offline')):
            self.assertEqual(self.client.get('/api/channels').status_code,503)
            self.assertEqual(self.client.get('/api/intelligence/topics').status_code,503)
            self.assertEqual(self.client.post('/api/recalculate-topic-metrics').status_code,503)
    def test_title_templates_do_not_invent_experiments_or_scores(self):
        with patch.dict(os.environ,{'OPENAI_API_KEY':'','GEMINI_API_KEY':''}):
            result=self.client.post('/api/llm/generate-titles',json={'topic':'Machining','archetype':'stress_test','count':3}).get_json()
        self.assertEqual(result['source'],'template');self.assertEqual(len(result['titles']),3)
        self.assertTrue(all('estimated_score' not in t and '100 Hours' not in t['title'] and not t['title'].startswith('I Tested') for t in result['titles']))
    def test_handles_use_precise_channel_lookup(self):
        yt=Mock()
        yt.channels().list.side_effect=lambda **kw: Mock(execute=lambda:{'items':[{'id':'UC'+'d'*22}]} if kw.get('forHandle') else {'items':[{'snippet':{'title':'Resolved channel'},'statistics':{},'contentDetails':{'relatedPlaylists':{'uploads':'playlist'}}}]})
        yt.playlistItems().list().execute.return_value={'items':[]}
        record,error=server.fetch_full_channel(yt,query='https://www.youtube.com/@resolved/videos')
        self.assertIsNone(error);self.assertEqual(record['name'],'Resolved channel')
        yt.search.assert_not_called()
        self.assertEqual(yt.channels().list.call_args_list[0].kwargs['forHandle'],'@resolved')
    def test_first_competitor_is_not_automatically_the_primary_channel(self):
        self.db.rows['channels']=[];server._last_add.clear()
        with patch.object(server,'build_yt',return_value=None),patch.object(server,'fetch_full_channel',return_value=(dict(CHANNELS[1]),None)):
            result=self.client.post('/api/channels/add',json={'q':'A competitor','is_primary':False})
        self.assertEqual(result.status_code,200)
        self.assertFalse(self.db.rows['channels'][0]['is_primary'])
    def test_missing_videos_table_falls_back_to_synced_cache_and_not_503(self):
        missing_exc=RuntimeError("{'message': \"Could not find the table 'public.videos' in the schema cache\", 'code': 'PGRST205'}")
        real_table=self.db.table
        def table_with_missing_videos(name):
            if name=='videos':
                m=Mock()
                m.select.return_value=m;m.order.return_value=m;m.range.return_value=m;m.upsert.return_value=m
                m.execute.side_effect=missing_exc
                return m
            return real_table(name)
        with patch.object(self.db,'table',side_effect=table_with_missing_videos):
            r_topics=self.client.get('/api/intelligence/topics?days=90&format=longform')
            r_base=self.client.get('/api/channel-baselines')
            self.assertEqual(r_topics.status_code,200)
            self.assertEqual(r_base.status_code,200)
            sync_payload={'channel_id':CHANNELS[1]['id'],'videos':[
                {'id':'sync_vid_001','title':'Machining setup guide','views':'1.2K','view_count':1200,'likes':'12','like_count':12,'comments':'3','comment_count':3,'duration_secs':300,'published_at':datetime.now(timezone.utc).isoformat()}
            ]}
            r_sync=self.client.post('/api/videos/sync',json=sync_payload)
            self.assertEqual(r_sync.status_code,200)
            self.assertEqual(r_sync.get_json()['synced'],1)
            r_topics_after=self.client.get('/api/intelligence/topics?days=90&format=longform')
            self.assertEqual(r_topics_after.status_code,200)
            self.assertEqual(len(r_topics_after.get_json()['videos']),1)
    def test_fetch_recent_videos_sets_boolean_is_short(self):
        yt=Mock()
        yt.channels().list().execute.return_value={'items':[{'contentDetails':{'relatedPlaylists':{'uploads':'UUtest'}}}]}
        yt.playlistItems().list().execute.return_value={'items':[
            {'snippet':{'resourceId':{'videoId':'vid_short_1'},'title':'Quick Tip','publishedAt':'2026-10-01T00:00:00Z','thumbnails':{'maxres':{'url':'https://i.ytimg.com/vi/s1/maxresdefault.jpg','width':1280,'height':720}}}},
            {'snippet':{'resourceId':{'videoId':'vid_long_01'},'title':'Full Guide','publishedAt':'2026-10-02T00:00:00Z','thumbnails':{'maxres':{'url':'https://i.ytimg.com/vi/l1/maxresdefault.jpg','width':1280,'height':720}}}}
        ]}
        yt.videos().list().execute.return_value={'items':[
            {'id':'vid_short_1','statistics':{'viewCount':'500','likeCount':'10','commentCount':'1'},'contentDetails':{'duration':'PT45S'}},
            {'id':'vid_long_01','statistics':{'viewCount':'1500','likeCount':'30','commentCount':'4'},'contentDetails':{'duration':'PT5M10S'}}
        ]}
        vids=server.fetch_recent_videos(yt,CHANNELS[0]['id'],n=2)
        by_id={v['id']:v for v in vids}
        self.assertIs(by_id['vid_short_1']['is_short'],True)
        self.assertIs(by_id['vid_long_01']['is_short'],False)
    def test_missing_creator_ideas_table_returns_local_mode_200(self):
        missing_exc=RuntimeError("{'message': \"Could not find the table 'public.creator_ideas' in the schema cache\", 'code': 'PGRST205'}")
        real_table=self.db.table
        def table_with_missing_ideas(name):
            if name=='creator_ideas':
                m=Mock()
                m.select.return_value=m;m.eq.return_value=m;m.limit.return_value=m;m.upsert.return_value=m;m.delete.return_value=m
                m.execute.side_effect=missing_exc
                return m
            return real_table(name)
        headers={'X-Creator-Workspace':'a'*40}
        with patch.object(self.db,'table',side_effect=table_with_missing_ideas):
            r_get=self.client.get('/api/creator/ideas',headers=headers)
            self.assertEqual(r_get.status_code,200)
            self.assertEqual(r_get.get_json()['storage'],'local')
            r_post=self.client.post('/api/creator/ideas',headers=headers,json={'idea':{'id':'i1','title':'Test idea','stage':'idea'}})
            self.assertEqual(r_post.status_code,200)
            self.assertEqual(r_post.get_json()['storage'],'local')
            r_del=self.client.delete('/api/creator/ideas/i1',headers=headers)
            self.assertEqual(r_del.status_code,200)
            self.assertEqual(r_del.get_json()['storage'],'local')


if __name__=='__main__':unittest.main()
