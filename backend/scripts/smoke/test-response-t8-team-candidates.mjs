import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

function assertVietnamese(result, status, code) {
  assert.equal(result.status, status, JSON.stringify(result.value));
  assert.equal(result.value?.code, code, JSON.stringify(result.value));
  assert.match(result.value?.message ?? '', /[\u0102-\u01b0\u1ea0-\u1ef9]/u, 'expected Vietnamese user-facing copy');
  assert.equal(result.headers.get('cache-control'), 'no-store');
}

async function addCandidateTeam(responseDb, coordinatorId, {
  id = randomUUID(), name, position, skills = ['T8_A', 'T8_C'],
  reportingMode = 'COORDINATOR', availability = 'AVAILABLE', status = 'ACTIVE',
  externalContactNote = 'Liên hệ kiểm thử T8',
}) {
  await responseDb.query(
    `INSERT INTO rescue_team
       (id,name,team_kind,reporting_mode,external_contact_note,availability,status)
     VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [id, `Đội ${name} ${id.slice(0, 8)}`,
      reportingMode === 'APP' ? 'VOLUNTEER' : 'OTHER', reportingMode, externalContactNote, availability, status],
  );
  await responseDb.query('INSERT INTO team_skill (team_id,skill_code) SELECT $1,unnest($2::text[])', [id, skills]);
  if (position) {
    await responseDb.query(
      `INSERT INTO team_position (team_id,location,accuracy_m,captured_at,source,set_by_user_id)
       VALUES ($1,ST_SetSRID(ST_MakePoint($2,$3),4326)::geography,10,$4,'COORDINATOR_REPORTED',$5)`,
      [id, position.longitude, position.latitude, position.captured_at, coordinatorId],
    );
  }
  return id;
}

export async function runTeamCandidatesSmoke({ responseDb, responseUrl, reporter, coordinator, otherCoordinator, appTeam, call, key }) {
  const addTeam = (options) => addCandidateTeam(responseDb, coordinator.id, options);
  await responseDb.query("INSERT INTO incident_category (code,display_name) VALUES ('T8_TEAM_CANDIDATES','Kiểm thử chọn đội') ON CONFLICT (code) DO NOTHING");
  await responseDb.query(
    `INSERT INTO incident_category_skill (category_code,skill_code) VALUES ('T8_TEAM_CANDIDATES','T8_A'),('T8_TEAM_CANDIDATES','T8_C')
     ON CONFLICT DO NOTHING`,
  );
  const request = await call(responseUrl, 'requests', {
    method: 'POST',
    body: {
      incident_category_code: 'T8_TEAM_CANDIDATES', description: 'Yêu cầu kiểm thử chọn đội.', people_affected: 1,
      reporter_name: 'Người báo tin T8', reporter_declared_danger: false,
      location: { type: 'Point', coordinates: [104.5, 14.5], source: 'GPS', accuracy_m: 5, captured_at: new Date().toISOString() },
    },
    headers: { Authorization: `Bearer ${reporter.token}`, 'Idempotency-Key': key() },
  });
  assert.equal(request.status, 201, JSON.stringify(request.value));
  const checkedScope = await responseDb.query(
    'SELECT campaign_id FROM assistance_request WHERE id=$1', [request.value.id],
  );
  assert.deepEqual(checkedScope.rows, [{ campaign_id: null }]);

  const endpoint = `requests/${request.value.id}/team-candidates`;
  assertVietnamese(await call(responseUrl, endpoint), 401, 'UNAUTHENTICATED');
  assertVietnamese(await call(responseUrl, endpoint, { headers: { Authorization: `Bearer ${reporter.token}` } }), 403, 'FORBIDDEN');
  assertVietnamese(await call(responseUrl, endpoint, { headers: { Authorization: `Bearer ${otherCoordinator.token}` } }), 403, 'FORBIDDEN');

  const invalidRadius = await call(responseUrl, `${endpoint}?radius_m=0`, {
    headers: { Authorization: `Bearer ${coordinator.token}` },
  });
  assert.equal(invalidRadius.status, 400, JSON.stringify(invalidRadius.value));
  assert.equal(invalidRadius.value?.code, 'VALIDATION_FAILED');
  assert.match(invalidRadius.value?.message ?? '', /[\u0102-\u01b0\u1ea0-\u1ef9]/u, 'expected Vietnamese validation copy');

  await responseDb.query('INSERT INTO team_skill (team_id,skill_code) VALUES ($1,\'T8_C\') ON CONFLICT DO NOTHING', [appTeam.value.id]);
  await responseDb.query(
    "UPDATE team_member SET leader_phone=$2 WHERE team_id=$1 AND member_role='LEADER' AND left_at IS NULL",
    [appTeam.value.id, '+84912345678'],
  );
  const staleTeam = await addTeam({
    name: 'vị trí cũ', position: { longitude: 104.5, latitude: 14.5, captured_at: new Date(Date.now() - 31 * 60_000) },
  });
  const missingTeam = await addTeam({ name: 'thiếu vị trí' });
  const futureTeam = await addTeam({
    name: 'thời gian tương lai', position: { longitude: 104.5, latitude: 14.5, captured_at: new Date(Date.now() + 60_000) },
  });
  const busyTeam = await addTeam({ name: 'đang có nhiệm vụ' });
  const farTeam = await addTeam({
    name: 'ngoài bán kính', position: { longitude: 104.9, latitude: 14.5, captured_at: new Date() },
  });
  const missingSkillTeam = await addTeam({
    name: 'thiếu kỹ năng', skills: ['T8_A'], position: { longitude: 104.5, latitude: 14.5, captured_at: new Date() },
  });
  const unavailableTeam = await addTeam({
    name: 'không sẵn sàng', availability: 'UNAVAILABLE',
    position: { longitude: 104.5, latitude: 14.5, captured_at: new Date() },
  });
  const inactiveTeam = await addTeam({
    name: 'đội ngừng hoạt động', status: 'INACTIVE',
    position: { longitude: 104.5, latitude: 14.5, captured_at: new Date() },
  });
  const appTeamWithoutLeader = await addTeam({
    name: 'đội ứng dụng thiếu trưởng đội', reportingMode: 'APP',
    position: { longitude: 104.5, latitude: 14.5, captured_at: new Date() },
  });

  const event = await responseDb.query(
    'SELECT id FROM request_event WHERE request_id=$1 ORDER BY occurred_at,id LIMIT 1', [request.value.id],
  );
  assert.equal(event.rowCount, 1);
  const busyMissionId = randomUUID();
  await responseDb.query(
    `INSERT INTO mission (id,request_id,team_id,work_cycle,status,coordinator_user_id,verification_revision)
     SELECT $1,r.id,$2,r.work_cycle,'OFFERED',$3,$4 FROM assistance_request r WHERE r.id=$5`,
    [busyMissionId, busyTeam, coordinator.id, event.rows[0].id, request.value.id],
  );
  const historicalMissionId = randomUUID();
  await responseDb.query(
    `INSERT INTO mission (id,request_id,team_id,work_cycle,status,coordinator_user_id,verification_revision,created_at)
     SELECT $1,r.id,$2,r.work_cycle,'COMPLETED',$3,$4,statement_timestamp()-interval '48 hours'
       FROM assistance_request r WHERE r.id=$5`,
    [historicalMissionId, appTeam.value.id, coordinator.id, event.rows[0].id, request.value.id],
  );
  await responseDb.query(
    `INSERT INTO mission_event (mission_id,actor_user_id,from_status,to_status,occurred_at,recorded_at)
     VALUES ($1,$2,'ON_SCENE','COMPLETED',statement_timestamp()-interval '48 hours',statement_timestamp()-interval '10 minutes')`,
    [historicalMissionId, coordinator.id],
  );

  // Only the last 17.5 hours of this radio-reported mission fall inside the rolling window.
  const clippedMissionId = randomUUID();
  await responseDb.query(
    `INSERT INTO mission (id,request_id,team_id,work_cycle,status,coordinator_user_id,verification_revision,created_at)
     SELECT $1,r.id,$2,r.work_cycle,'CANCELLED',$3,$4,statement_timestamp()-interval '27 hours'
       FROM assistance_request r WHERE r.id=$5`,
    [clippedMissionId, missingTeam, coordinator.id, event.rows[0].id, request.value.id],
  );
  await responseDb.query(
    `INSERT INTO mission_event (mission_id,actor_user_id,from_status,to_status,occurred_at,recorded_basis,reported_by,reason)
     VALUES ($1,$2,'OFFERED','ACCEPTED',statement_timestamp()-interval '26 hours','RADIO','Đội trưởng','Báo qua bộ đàm'),
            ($1,$2,'ACCEPTED','CANCELLED',statement_timestamp()-interval '390 minutes','RADIO','Đội trưởng','Đã hủy')`,
    [clippedMissionId, coordinator.id],
  );

  const candidates = await call(responseUrl, endpoint, { headers: { Authorization: `Bearer ${coordinator.token}` } });
  assert.equal(candidates.status, 200, JSON.stringify(candidates.value));
  assert.equal(candidates.headers.get('cache-control'), 'no-store');
  assert.deepEqual(candidates.value.parameters, {
    shift_cap_hours: 16, radius_m: 10_000, position_max_age_s: 1_800, priority: null, reference_request_id: request.value.id, distance_tolerance_m: 2_000,
  });
  const appCandidate = candidates.value.items.find((item) => item.team.id === appTeam.value.id);
  assert.ok(appCandidate, 'eligible fresh APP team is included');
  assert.ok(appCandidate.leader_name);
  assert.equal(appCandidate.leader_phone, '+84912345678');
  assert.ok(appCandidate.distance_m > 0 && appCandidate.distance_m < 2_000);
  assert.equal(appCandidate.position_age_s >= 0 && appCandidate.position_age_s <= 1_800, true);
  assert.equal(appCandidate.accuracy_m, null);
  assert.equal(appCandidate.recent_missions_24h, 1, 'server-recorded mission event counts once even when its occurred_at is old');
  assert.equal(appCandidate.worked_hours_24h, 0);
  assert.equal(appCandidate.needs_rest, false);
  assert.equal(appCandidate.has_active_work, false);
  assert.equal(appCandidate.in_band, true);
  assert.equal(appCandidate.suggested, true);
  assert.equal(JSON.stringify(candidates.value).includes('coordinates'), false, 'team coordinates stay private');
  const unknownIds = candidates.value.unknown_position.map((item) => item.team.id);
  assert.ok(unknownIds.includes(staleTeam));
  assert.ok(unknownIds.includes(missingTeam));
  assert.ok(unknownIds.includes(futureTeam));
  const missing = candidates.value.unknown_position.find((item) => item.team.id === missingTeam);
  assert.equal(missing.position_age_s, null);
  assert.equal(missing.worked_hours_24h, 17.5);
  assert.equal(missing.needs_rest, true);
  assert.equal(missing.suggested, false);
  assert.ok(candidates.value.unknown_position.find((item) => item.team.id === staleTeam).position_age_s > 1_800);
  assert.ok(candidates.value.unknown_position.find((item) => item.team.id === futureTeam).position_age_s < 0);
  assert.equal(unknownIds.includes(busyTeam), false, 'busy teams are not in unknown_position');
  assert.equal(candidates.value.items.some((item) => item.team.id === busyTeam), false, 'busy teams are not in items');
  assert.equal(candidates.value.items.some((item) => item.team.id === farTeam), false, 'fresh teams outside radius are omitted');
  assert.equal(candidates.value.items.some((item) => item.team.id === missingSkillTeam), false, 'missing required skills are excluded');
  const eligibilityExcludedTeams = [
    unavailableTeam, inactiveTeam, appTeamWithoutLeader,
  ];
  for (const teamId of eligibilityExcludedTeams) {
    assert.equal(candidates.value.items.some((item) => item.team.id === teamId), false, `${teamId} must not be a candidate`);
    assert.equal(unknownIds.includes(teamId), false, `${teamId} must not be an unknown-position candidate`);
  }

  const noFresh = await call(responseUrl, `${endpoint}?radius_m=1`, { headers: { Authorization: `Bearer ${coordinator.token}` } });
  assert.equal(noFresh.status, 200, JSON.stringify(noFresh.value));
  assert.deepEqual(noFresh.value.items, []);
  assert.equal(noFresh.value.unknown_position.some((item) => item.suggested), false);

  const p1Request = await call(responseUrl, 'requests', {
    method: 'POST',
    body: {
      incident_category_code: 'T8_TEAM_CANDIDATES', description: 'Yêu cầu P1 kiểm thử khoảng cách.', people_affected: 1,
      reporter_name: 'Người báo tin T8', reporter_declared_danger: false,
      location: { type: 'Point', coordinates: [105.2, 15.2], source: 'GPS', accuracy_m: 5, captured_at: new Date().toISOString() },
    },
    headers: { Authorization: `Bearer ${reporter.token}`, 'Idempotency-Key': key() },
  });
  assert.equal(p1Request.status, 201, JSON.stringify(p1Request.value));
  await responseDb.query(
    "UPDATE assistance_request SET priority='P1',priority_basis='COMPLETE' WHERE id=$1",
    [p1Request.value.id],
  );

  const fartherTeamId = `0${randomUUID().slice(1)}`;
  const nearestTeamId = `f${randomUUID().slice(1)}`;
  assert.ok(fartherTeamId < nearestTeamId, 'farther team id sorts first to expose a rounded-distance tie');
  await addTeam({
    id: fartherTeamId, name: 'P1 xa hơn', position: { longitude: 105.2000012, latitude: 15.2, captured_at: new Date() },
  });
  await addTeam({
    id: nearestTeamId, name: 'P1 gần hơn', position: { longitude: 105.200001, latitude: 15.2, captured_at: new Date() },
  });

  const p1Distance = await responseDb.query(
    `SELECT ST_Distance(ST_SetSRID(ST_MakePoint(105.2,15.2),4326)::geography,
                        ST_SetSRID(ST_MakePoint(105.2000012,15.2),4326)::geography) AS farther_m,
            ST_Distance(ST_SetSRID(ST_MakePoint(105.2,15.2),4326)::geography,
                        ST_SetSRID(ST_MakePoint(105.200001,15.2),4326)::geography) AS nearest_m`,
  );
  const fartherDistance = Number(p1Distance.rows[0].farther_m);
  const nearestDistance = Number(p1Distance.rows[0].nearest_m);
  assert.ok(nearestDistance < fartherDistance);
  const roundedP1Distances = await responseDb.query(
    `SELECT round($1::numeric,1) AS farther_m,round($2::numeric,1) AS nearest_m`, [fartherDistance, nearestDistance],
  );
  assert.equal(Number(roundedP1Distances.rows[0].farther_m), Number(roundedP1Distances.rows[0].nearest_m));

  const p1Candidates = await call(responseUrl, `requests/${p1Request.value.id}/team-candidates?radius_m=10`, {
    headers: { Authorization: `Bearer ${coordinator.token}` },
  });
  assert.equal(p1Candidates.status, 200, JSON.stringify(p1Candidates.value));
  assert.deepEqual(p1Candidates.value.items.map((item) => item.team.id), [nearestTeamId, fartherTeamId]);
  assert.equal(p1Candidates.value.items.find((item) => item.team.id === nearestTeamId).suggested, true);
  assert.equal(p1Candidates.value.items.find((item) => item.team.id === fartherTeamId).suggested, false);
  assert.equal(p1Candidates.value.items[0].distance_m, p1Candidates.value.items[1].distance_m);

  // Reuse only our own unscoped probe. Never re-prioritize or claim the demo SOS.
  const anchor = await responseDb.query(
    "SELECT id FROM assistance_request WHERE tracking_code='GHEPDN0002'",
  );
  if (!anchor.rowCount) return;
  const probe = p1Request.value.id;
  try {
    await responseDb.query(
      'UPDATE request_subject SET location=(SELECT location FROM request_subject WHERE request_id=$2) WHERE request_id=$1',
      [probe, anchor.rows[0].id],
    );
    for (const priority of ['P1', 'P2']) {
      await responseDb.query(
        "UPDATE assistance_request SET incident_category_code='FLOOD',priority=$2 WHERE id=$1",
        [probe, priority],
      );
      const candidates = await call(responseUrl, `requests/${probe}/team-candidates`, {
        headers: { Authorization: `Bearer ${coordinator.token}` },
      });
      assert.equal(candidates.status, 200);
      const [tired, busy, fresh] = ['01', '02', '03'].map(number =>
        candidates.value.items.find(item => item.team.name === 'Đội xuồng ' + number));
      assert.ok(tired && busy && fresh, 'expected all three workload fixtures');
      assert.deepEqual([tired, busy, fresh].map(item => item.worked_hours_24h), [16.5, 4, 0]);
      assert.ok(tired.distance_m < busy.distance_m && busy.distance_m < fresh.distance_m);
      assert.ok(tired.needs_rest && !tired.suggested);
      assert.equal(busy.suggested, priority === 'P1');
      assert.equal(fresh.suggested, priority === 'P2');
      if (priority === 'P2') assert.ok(busy.in_band && fresh.in_band);
    }
  } finally {
    await responseDb.query("UPDATE assistance_request SET incident_category_code='T8_TEAM_CANDIDATES',priority='P1' WHERE id=$1", [probe]);
    await responseDb.query('UPDATE request_subject SET location=ST_SetSRID(ST_MakePoint(105.2,15.2),4326)::geography WHERE request_id=$1', [probe]);
  }
}
