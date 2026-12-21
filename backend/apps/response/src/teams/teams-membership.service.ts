import { Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { Request } from 'express';
import type { DataSource, EntityManager } from 'typeorm';
import { AppError } from '@c48/technical/errors/errors';
import { canonicalRequestHash, IdempotencyService, IdempotentResult } from '@c48/technical/idempotency/idempotency';
import { decodeKeysetCursor, encodeKeysetCursor } from '@c48/technical/pagination/keyset';
import { hasPermission } from '@c48/identity-contracts/permissions';
import { ReporterSession, ReporterSessionService } from '../requests/reporter-session';
import { AddTeamMemberDto, TeamMemberCandidatesQueryDto, TeamMembersPageQueryDto, TransferTeamLeaderDto } from './teams.dto';
import { TeamRow, validateExpectedVersion } from './teams.helpers';
import { TeamsQueriesService } from './teams-queries.service';

type TeamCommandRequest = Request & { idempotencyKey?: string };
type MemberRole = 'LEADER' | 'MEMBER';
type MemberRow = { user_id?: string; member_role: MemberRole; left_at: Date | string | null };
type TeamMembershipView = {
  outcome?: 'ADDED' | 'INVITED';
  team_id: string;
  team_name?: string;
  user_id: string;
  member_role?: MemberRole;
  joined_at?: string;
  invitation_id?: string;
  status?: 'PENDING';
};
type TeamInvitationRow = {
  id: string;
  team_id: string;
  invitee_user_id: string;
  invited_by_user_id: string;
  status: 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'CANCELLED';
  created_at: Date | string;
  responded_at: Date | string | null;
};
type TeamMemberListRow = { user_id: string; member_role: MemberRole; joined_at: Date | string };
type TeamMemberListStage = 'SESSION' | 'TEAM_LOOKUP' | 'AUTHORIZATION' | 'MEMBER_QUERY' | 'IDENTITY_LOOKUP' | 'RESPONSE_MAPPING';

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

const memberErrorMappings = {
  unique: {
    team_member_one_team_uq: 'USER_IN_OTHER_TEAM',
    team_one_leader_uq: 'LEADER_REQUIRED',
  },
};

function membershipEntityId(teamId: string, userId: string): string {
  return `${teamId}:${userId}`;
}

function timestamp(value: Date | string): string {
  const parsed = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(parsed.getTime())) throw new AppError('INTERNAL_ERROR', { status: 500 });
  return parsed.toISOString();
}

@Injectable()
export class TeamsMembershipService {
  private readonly logger = new Logger(TeamsMembershipService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly idempotency: IdempotencyService,
    private readonly sessions: ReporterSessionService,
    private readonly queries: TeamsQueriesService,
  ) {}

  async listMembers(teamId: string, dto: TeamMembersPageQueryDto, request: TeamCommandRequest) {
    let stage: TeamMemberListStage = 'SESSION';
    try {
      const session = await this.sessions.require(request);
      stage = 'TEAM_LOOKUP';
      const team = await this.findTeam(this.dataSource, teamId);
      stage = 'AUTHORIZATION';
      const canManageMembers = await this.canManage(team, session);
      if (!canManageMembers) await this.assertCanRead(team, session);

      const filters = { route: 'response.team.members', team_id: teamId, user_id: session.userId, grants: session.grants };
      const cursor = dto.cursor ? decodeKeysetCursor(dto.cursor, filters) : undefined;
      if (cursor && (cursor.sort.length !== 1 || typeof cursor.sort[0] !== 'string' ||
          !uuidPattern.test(cursor.id) || String(cursor.sort[0]).toLowerCase() !== cursor.id.toLowerCase())) {
        throw new AppError('CURSOR_INVALID', { status: 400 });
      }

      stage = 'MEMBER_QUERY';
      const limit = dto.limit ?? 50;
      const rows = await this.dataSource.query(
        `SELECT tm.user_id,tm.member_role,
                COALESCE((SELECT a.created_at FROM audit_log a
                           WHERE a.entity_type='team_member' AND a.entity_id=(tm.team_id::text || ':' || tm.user_id::text)
                             AND a.action='TEAM_MEMBER_ADDED'
                           ORDER BY a.created_at DESC,a.id DESC LIMIT 1),$3::timestamptz) AS joined_at
           FROM team_member tm
          WHERE tm.team_id=$1::uuid AND tm.left_at IS NULL
            AND ($2::uuid IS NULL OR tm.user_id>$2::uuid)
          ORDER BY tm.user_id ASC LIMIT $4`,
        [teamId, cursor?.sort[0] ?? null, team.created_at, limit + 1],
      ) as TeamMemberListRow[];
      const more = rows.length > limit;
      const page = rows.slice(0, limit);

      stage = 'IDENTITY_LOOKUP';
      const profiles = await this.sessions.lookupUsers(page.map(({ user_id }) => user_id));
      const displayNames = new Map(profiles.map(({ id, display_name }) => [id, display_name]));
      const last = page.at(-1);

      stage = 'RESPONSE_MAPPING';
      return {
        team_id: teamId,
        can_manage_members: canManageMembers,
        items: page.map((row) => ({
          user_id: row.user_id,
          display_name: displayNames.get(row.user_id)!,
          member_role: row.member_role,
          joined_at: timestamp(row.joined_at),
        })),
        more,
        ...(more && last ? { cursor: encodeKeysetCursor([last.user_id], last.user_id, filters) } : {}),
      };
    } catch (error) {
      const isServerError = !(error instanceof AppError) || error.status === undefined || error.status >= 500;
      if (isServerError) this.logger.error(`TEAM_MEMBERS_LIST_FAILED_AT_${stage}`);
      throw error;
    }
  }

  async listMemberCandidates(teamId: string, dto: TeamMemberCandidatesQueryDto, request: TeamCommandRequest) {
    const session = await this.sessions.require(request);
    const team = await this.findTeam(this.dataSource, teamId);
    await this.assertCanManage(team, session);

    const query = (dto.query ?? '').trim().toLowerCase();
    const filters = { route: 'response.team.member-candidates', team_id: teamId, user_id: session.userId, grants: session.grants, query };
    const cursor = dto.cursor ? decodeKeysetCursor(dto.cursor, filters) : undefined;
    if (cursor && (cursor.sort.length !== 1 || typeof cursor.sort[0] !== 'string' ||
        cursor.id.toLowerCase() !== teamId.toLowerCase())) {
      throw new AppError('CURSOR_INVALID', { status: 400 });
    }

    const limit = dto.limit ?? 50;
    type Candidate = {
      user_id: string;
      username: string;
      display_name: string;
      candidate_kind: 'VOLUNTEER' | 'CITIZEN';
      pending_invitation: boolean;
    };
    const items: Candidate[] = [];
    let sourceCursor = cursor?.sort[0] as string | undefined;
    // Identity paginates volunteers & citizens; Response owns membership & pending invitations.
    for (;;) {
      const beforePage = sourceCursor;
      const page = await this.sessions.searchActiveUsers(
        query,
        sourceCursor,
        Math.max(1, limit - items.length),
        ['VOLUNTEER', 'CITIZEN'],
      );
      const ids = page.items.map(({ id }) => id);
      const assigned = ids.length ? await this.dataSource.query(
        'SELECT user_id FROM team_member WHERE user_id=ANY($1::uuid[]) AND left_at IS NULL', [ids],
      ) as Array<{ user_id: string }> : [];
      const assignedIds = new Set(assigned.map(({ user_id }) => user_id));
      const pendingInvites = ids.length ? await this.dataSource.query(
        `SELECT invitee_user_id FROM team_member_invitation
          WHERE team_id=$1::uuid AND invitee_user_id=ANY($2::uuid[]) AND status='PENDING'`,
        [teamId, ids],
      ) as Array<{ invitee_user_id: string }> : [];
      const pendingInviteIds = new Set(pendingInvites.map(({ invitee_user_id }) => invitee_user_id));
      const available = page.items.filter(({ id }) => !assignedIds.has(id));
      if (items.length === limit && available.length) {
        return { items, more: true, cursor: encodeKeysetCursor([beforePage!], teamId, filters) };
      }
      items.push(...available.map(({ id, username, display_name, is_volunteer }) => ({
        user_id: id,
        username,
        display_name,
        candidate_kind: is_volunteer === false ? 'CITIZEN' as const : 'VOLUNTEER' as const,
        pending_invitation: pendingInviteIds.has(id),
      })));
      if (!page.more || !page.cursor) return { items, more: false };
      if (page.cursor === sourceCursor) throw new AppError('IDENTITY_UNAVAILABLE', { status: 503 });
      sourceCursor = page.cursor;
    }
  }

  async addMember(
    teamId: string,
    dto: AddTeamMemberDto,
    key: string,
    request: TeamCommandRequest,
  ): Promise<IdempotentResult<TeamMembershipView>> {
    const session = await this.sessions.require(request);
    const team = await this.findTeam(this.dataSource, teamId);
    await this.assertCanManage(team, session);

    return this.idempotency.execute(this.dataSource, {
      scopeKey: `response.team:${teamId}:${session.userId}`,
      command: 'response.teams.members.add',
      key,
      requestHash: canonicalRequestHash({ team_id: teamId, actor_user_id: session.userId, dto }),
      databaseErrorMappings: memberErrorMappings,
      execute: async (manager) => {
        const eligibility = await this.sessions.teamLeaderEligibility(dto.user_id);
        if (!eligibility.eligible && eligibility.reason === 'USER_NOT_FOUND') {
          throw new AppError('NOT_FOUND', { status: 404 });
        }
        if (!eligibility.eligible && eligibility.reason === 'USER_INACTIVE') {
          throw new AppError('STATE_TRANSITION_INVALID', { status: 409 });
        }
        const lockedTeam = await this.findTeam(manager, teamId, true);
        await this.assertCanManage(lockedTeam, session, manager);
        const activeTeams = await manager.query(
          'SELECT team_id FROM team_member WHERE user_id=$1 AND left_at IS NULL FOR UPDATE',
          [dto.user_id],
        ) as Array<{ team_id: string }>;
        if (activeTeams.some(({ team_id: activeTeamId }) => activeTeamId !== teamId)) {
          throw new AppError('USER_IN_OTHER_TEAM', { status: 409 });
        }

        // Citizen without VOLUNTEER role: send team invitation notice instead of direct add.
        if (!eligibility.eligible && eligibility.reason === 'VOLUNTEER_GRANT_REQUIRED') {
          const existingInvites = await manager.query(
            `SELECT id, team_id, invitee_user_id, invited_by_user_id, status, created_at, responded_at
               FROM team_member_invitation
              WHERE team_id=$1 AND invitee_user_id=$2 AND status='PENDING'
              FOR UPDATE`,
            [teamId, dto.user_id],
          ) as TeamInvitationRow[];
          let invitationId = existingInvites[0]?.id;
          if (!invitationId) {
            const inserted = await manager.query(
              `INSERT INTO team_member_invitation (team_id, invitee_user_id, invited_by_user_id, status)
               VALUES ($1, $2, $3, 'PENDING')
               RETURNING id`,
              [teamId, dto.user_id, session.userId],
            ) as Array<{ id: string }>;
            invitationId = inserted[0]?.id;
            if (!invitationId) throw new AppError('INTERNAL_ERROR', { status: 500 });

            const inviterProfiles = await this.sessions.lookupUsers([session.userId]).catch(() => []);
            const inviterName = inviterProfiles[0]?.display_name || 'Quản trị / Đội trưởng';
            await manager.query(
              `INSERT INTO notice (recipient_user_id, source_id, source_version, notice_type, payload)
               VALUES ($1, $2, 1, 'TEAM_INVITATION', $3::jsonb)
               ON CONFLICT (source_id, source_version, recipient_user_id, notice_type) DO NOTHING`,
              [
                dto.user_id,
                invitationId,
                JSON.stringify({
                  invitation_id: invitationId,
                  team_id: teamId,
                  team_name: lockedTeam.name,
                  invited_by_user_id: session.userId,
                  invited_by_name: inviterName,
                  status: 'PENDING',
                }),
              ],
            );
            await this.auditMember(
              manager,
              session.userId,
              'TEAM_MEMBER_INVITED',
              teamId,
              dto.user_id,
              null,
              { team_id: teamId, user_id: dto.user_id, invitation_id: invitationId, idempotency_key: key },
            );
          }
          return {
            status: 201,
            value: {
              outcome: 'INVITED' as const,
              invitation_id: invitationId,
              team_id: teamId,
              team_name: lockedTeam.name,
              user_id: dto.user_id,
              status: 'PENDING' as const,
            },
            resource: { type: 'team_member_invitation', id: invitationId },
          };
        }

        const currentRows = await manager.query(
          'SELECT member_role,left_at FROM team_member WHERE team_id=$1 AND user_id=$2 FOR UPDATE',
          [teamId, dto.user_id],
        ) as MemberRow[];
        const current = currentRows[0];
        if (current?.left_at === null) {
          const joinedAt = await this.latestJoinedAt(manager, teamId, dto.user_id, lockedTeam.created_at);
          const membershipState = {
            team_id: teamId, user_id: dto.user_id, member_role: current.member_role, left_at: null,
          };
          await this.auditMember(
            manager,
            session.userId,
            'TEAM_MEMBER_ADD_CONFIRMED',
            teamId,
            dto.user_id,
            membershipState,
            { ...membershipState, joined_at: joinedAt, idempotency_key: key },
          );
          return {
            status: 201,
            value: { team_id: teamId, user_id: dto.user_id, member_role: current.member_role, joined_at: joinedAt },
            resource: { type: 'team_member', id: dto.user_id },
          };
        }

        let before: Record<string, unknown> | null = null;
        if (current) {
          before = { team_id: teamId, user_id: dto.user_id, member_role: current.member_role, left_at: current.left_at };
          await manager.query(
            `UPDATE team_member SET member_role='MEMBER',left_at=NULL WHERE team_id=$1 AND user_id=$2 RETURNING member_role`,
            [teamId, dto.user_id],
          );
        } else {
          await manager.query(
            `INSERT INTO team_member (team_id,user_id,member_role) VALUES ($1,$2,'MEMBER') RETURNING member_role`,
            [teamId, dto.user_id],
          );
        }
        const joinedAt = await this.auditMember(
          manager,
          session.userId,
          'TEAM_MEMBER_ADDED',
          teamId,
          dto.user_id,
          before,
          { team_id: teamId, user_id: dto.user_id, member_role: 'MEMBER', idempotency_key: key },
        );
        return {
          status: 201,
          value: { team_id: teamId, user_id: dto.user_id, member_role: 'MEMBER', joined_at: joinedAt },
          resource: { type: 'team_member', id: dto.user_id },
        };
      },
      replay: async (manager, resource) => {
        if (resource?.type === 'team_member_invitation' && resource.id) {
          const rows = await manager.query(
            'SELECT i.id, i.team_id, i.invitee_user_id, t.name AS team_name FROM team_member_invitation i JOIN rescue_team t ON t.id=i.team_id WHERE i.id=$1',
            [resource.id],
          ) as Array<{ id: string; team_id: string; invitee_user_id: string; team_name: string }>;
          const row = rows[0];
          if (!row) throw new AppError('INTERNAL_ERROR', { status: 500 });
          return {
            outcome: 'INVITED' as const,
            invitation_id: row.id,
            team_id: row.team_id,
            team_name: row.team_name,
            user_id: row.invitee_user_id,
            status: 'PENDING' as const,
          };
        }
        if (resource?.type !== 'team_member' || resource.id !== dto.user_id) throw new AppError('INTERNAL_ERROR', { status: 500 });
        return this.replayAddedMember(manager, teamId, dto.user_id, key);
      },
    });
  }

  async acceptInvitation(invitationId: string, key: string, request: TeamCommandRequest): Promise<IdempotentResult<Record<string, unknown>>> {
    const session = await this.sessions.require(request);
    return this.idempotency.execute(this.dataSource, {
      scopeKey: `response.team.invitation:${invitationId}:${session.userId}`,
      command: 'response.teams.invitations.accept',
      key,
      requestHash: canonicalRequestHash({ invitation_id: invitationId, user_id: session.userId, action: 'ACCEPT' }),
      databaseErrorMappings: memberErrorMappings,
      execute: async (manager) => {
        const rows = await manager.query(
          `SELECT id, team_id, invitee_user_id, invited_by_user_id, status, created_at, responded_at
             FROM team_member_invitation
            WHERE id=$1 AND invitee_user_id=$2
            FOR UPDATE`,
          [invitationId, session.userId],
        ) as TeamInvitationRow[];
        const inv = rows[0];
        if (!inv) throw new AppError('NOT_FOUND', { status: 404 });
        if (inv.status !== 'PENDING') {
          throw new AppError('STATE_TRANSITION_INVALID', {
            status: 409,
            userMessage: 'Lời mời này đã được phản hồi hoặc không còn hiệu lực.',
          });
        }
        const team = await this.findTeam(manager, inv.team_id, true);
        const activeTeams = await manager.query(
          'SELECT team_id FROM team_member WHERE user_id=$1 AND left_at IS NULL FOR UPDATE',
          [session.userId],
        ) as Array<{ team_id: string }>;
        if (activeTeams.some(({ team_id: activeTeamId }) => activeTeamId !== inv.team_id)) {
          throw new AppError('USER_IN_OTHER_TEAM', { status: 409 });
        }

        await this.sessions.grantVolunteerRole(
          session.userId,
          inv.invited_by_user_id,
          `Công dân chấp nhận lời mời gia nhập đội cứu hộ ${team.name}.`,
        );

        const existingMembers = await manager.query(
          'SELECT member_role, left_at FROM team_member WHERE team_id=$1 AND user_id=$2 FOR UPDATE',
          [inv.team_id, session.userId],
        ) as MemberRow[];
        if (existingMembers[0]) {
          await manager.query(
            `UPDATE team_member SET member_role='MEMBER', left_at=NULL WHERE team_id=$1 AND user_id=$2`,
            [inv.team_id, session.userId],
          );
        } else {
          await manager.query(
            `INSERT INTO team_member (team_id, user_id, member_role) VALUES ($1, $2, 'MEMBER')`,
            [inv.team_id, session.userId],
          );
        }
        await manager.query(
          `UPDATE team_member_invitation SET status='ACCEPTED', responded_at=clock_timestamp() WHERE id=$1`,
          [inv.id],
        );
        await manager.query(
          `UPDATE team_member_invitation SET status='CANCELLED', responded_at=clock_timestamp()
            WHERE invitee_user_id=$1 AND id<>$2 AND status='PENDING'`,
          [session.userId, inv.id],
        );
        await manager.query(
          `UPDATE notice
              SET read_at=COALESCE(read_at, clock_timestamp()),
                  payload=payload || '{"status":"ACCEPTED"}'::jsonb
            WHERE source_id=$1 AND recipient_user_id=$2 AND notice_type='TEAM_INVITATION'`,
          [inv.id, session.userId],
        );
        await this.auditMember(
          manager,
          session.userId,
          'TEAM_MEMBER_ADDED',
          inv.team_id,
          session.userId,
          null,
          { team_id: inv.team_id, user_id: session.userId, member_role: 'MEMBER', invitation_id: inv.id, idempotency_key: key },
        );
        return {
          status: 200,
          value: {
            invitation_id: inv.id,
            team_id: inv.team_id,
            team_name: team.name,
            user_id: session.userId,
            member_role: 'MEMBER',
            status: 'ACCEPTED',
            role_granted: 'VOLUNTEER',
          },
          resource: { type: 'team_member_invitation', id: inv.id },
        };
      },
      replay: async (manager) => {
        const rows = await manager.query(
          `SELECT i.id, i.team_id, t.name AS team_name FROM team_member_invitation i JOIN rescue_team t ON t.id=i.team_id WHERE i.id=$1`,
          [invitationId],
        ) as Array<{ id: string; team_id: string; team_name: string }>;
        const row = rows[0];
        if (!row) throw new AppError('NOT_FOUND', { status: 404 });
        return {
          invitation_id: row.id,
          team_id: row.team_id,
          team_name: row.team_name,
          user_id: session.userId,
          member_role: 'MEMBER',
          status: 'ACCEPTED',
          role_granted: 'VOLUNTEER',
        };
      },
    });
  }

  async declineInvitation(invitationId: string, key: string, request: TeamCommandRequest): Promise<IdempotentResult<Record<string, unknown>>> {
    const session = await this.sessions.require(request);
    return this.idempotency.execute(this.dataSource, {
      scopeKey: `response.team.invitation:${invitationId}:${session.userId}`,
      command: 'response.teams.invitations.decline',
      key,
      requestHash: canonicalRequestHash({ invitation_id: invitationId, user_id: session.userId, action: 'DECLINE' }),
      execute: async (manager) => {
        const rows = await manager.query(
          `SELECT id, team_id, invitee_user_id, invited_by_user_id, status, created_at, responded_at
             FROM team_member_invitation
            WHERE id=$1 AND invitee_user_id=$2
            FOR UPDATE`,
          [invitationId, session.userId],
        ) as TeamInvitationRow[];
        const inv = rows[0];
        if (!inv) throw new AppError('NOT_FOUND', { status: 404 });
        if (inv.status !== 'PENDING') {
          throw new AppError('STATE_TRANSITION_INVALID', {
            status: 409,
            userMessage: 'Lời mời này đã được phản hồi hoặc không còn hiệu lực.',
          });
        }
        await manager.query(
          `UPDATE team_member_invitation SET status='DECLINED', responded_at=clock_timestamp() WHERE id=$1`,
          [inv.id],
        );
        await manager.query(
          `UPDATE notice
              SET read_at=COALESCE(read_at, clock_timestamp()),
                  payload=payload || '{"status":"DECLINED"}'::jsonb
            WHERE source_id=$1 AND recipient_user_id=$2 AND notice_type='TEAM_INVITATION'`,
          [inv.id, session.userId],
        );
        return {
          status: 200,
          value: { invitation_id: inv.id, team_id: inv.team_id, status: 'DECLINED' },
          resource: { type: 'team_member_invitation', id: inv.id },
        };
      },
      replay: async (manager) => {
        const rows = await manager.query(
          'SELECT id, team_id FROM team_member_invitation WHERE id=$1',
          [invitationId],
        ) as Array<{ id: string; team_id: string }>;
        const row = rows[0];
        if (!row) throw new AppError('NOT_FOUND', { status: 404 });
        return { invitation_id: row.id, team_id: row.team_id, status: 'DECLINED' };
      },
    });
  }

  async removeMember(
    teamId: string,
    userId: string,
    key: string,
    request: TeamCommandRequest,
  ): Promise<IdempotentResult<null>> {
    const session = await this.sessions.require(request);
    const team = await this.findTeam(this.dataSource, teamId);
    await this.assertCanManage(team, session);

    return this.idempotency.execute(this.dataSource, {
      scopeKey: `response.team:${teamId}:${session.userId}`,
      command: 'response.teams.members.remove',
      key,
      requestHash: canonicalRequestHash({ team_id: teamId, actor_user_id: session.userId, user_id: userId }),
      databaseErrorMappings: memberErrorMappings,
      execute: async (manager) => {
        const lockedTeam = await this.findTeam(manager, teamId, true);
        await this.assertCanManage(lockedTeam, session, manager);
        const rows = await manager.query(
          'SELECT member_role,left_at FROM team_member WHERE team_id=$1 AND user_id=$2 FOR UPDATE',
          [teamId, userId],
        ) as MemberRow[];
        const member = rows[0];
        if (!member || member.left_at !== null) throw new AppError('NOT_FOUND', { status: 404 });
        if (member.member_role === 'LEADER') throw new AppError('LEADER_REQUIRED', { status: 409 });
        const [updated] = await manager.query(
          `UPDATE team_member SET left_at=transaction_timestamp() WHERE team_id=$1 AND user_id=$2 AND left_at IS NULL RETURNING left_at`,
          [teamId, userId],
        ) as [Array<{ left_at: Date | string }>, number];
        if (!updated?.[0]) throw new AppError('NOT_FOUND', { status: 404 });
        await this.auditMember(manager, session.userId, 'TEAM_MEMBER_REMOVED', teamId, userId,
          { team_id: teamId, user_id: userId, member_role: member.member_role },
          { team_id: teamId, user_id: userId, member_role: member.member_role, left_at: updated[0].left_at });
        return { status: 204, value: null, resource: null };
      },
      replay: async () => null,
    });
  }

  async transferLeader(
    teamId: string,
    dto: TransferTeamLeaderDto,
    key: string,
    request: TeamCommandRequest,
  ): Promise<IdempotentResult<Record<string, unknown>>> {
    const session = await this.sessions.require(request);
    const team = await this.findTeam(this.dataSource, teamId);
    this.assertCanTransfer(team, session);

    return this.idempotency.execute(this.dataSource, {
      scopeKey: `response.team:${teamId}:${session.userId}`,
      command: 'response.teams.leader.transfer',
      key,
      requestHash: canonicalRequestHash({ team_id: teamId, actor_user_id: session.userId, dto }),
      databaseErrorMappings: memberErrorMappings,
      execute: async (manager) => {
        await this.assertEligibleLeader(dto.user_id);
        const lockedTeam = await this.findTeam(manager, teamId, true);
        this.assertCanTransfer(lockedTeam, session);
        validateExpectedVersion(Number(lockedTeam.version), dto.expected_version);
        const duty = await manager.query('SELECT 1 FROM rescue_team WHERE id=$1 AND transfer_duty_id IS NOT NULL', [teamId]);
        if (duty.length) throw new AppError('TEAM_BUSY', { status: 409 });
        const targets = await manager.query(
          'SELECT member_role FROM team_member WHERE team_id=$1 AND user_id=$2 AND left_at IS NULL FOR UPDATE',
          [teamId, dto.user_id],
        ) as Array<{ member_role: MemberRole }>;
        if (!targets[0]) throw new AppError('NOT_FOUND', { status: 404 });
        const leaders = await manager.query(
          `SELECT user_id FROM team_member WHERE team_id=$1 AND member_role='LEADER' AND left_at IS NULL FOR UPDATE`,
          [teamId],
        ) as Array<{ user_id: string }>;
        const oldLeaderId = leaders[0]?.user_id ?? null;
        let version = Number(lockedTeam.version);
        if (oldLeaderId !== dto.user_id) {
          if (oldLeaderId) {
            await manager.query(
              `UPDATE team_member SET member_role='MEMBER' WHERE team_id=$1 AND user_id=$2 AND left_at IS NULL RETURNING user_id`,
              [teamId, oldLeaderId],
            );
          }
          await manager.query(
            `UPDATE team_member SET member_role='LEADER' WHERE team_id=$1 AND user_id=$2 AND left_at IS NULL RETURNING user_id`,
            [teamId, dto.user_id],
          );
          const [updated] = await manager.query(
            'UPDATE rescue_team SET version=version+1 WHERE id=$1 AND version=$2 RETURNING version',
            [teamId, dto.expected_version],
          ) as [Array<{ version: number }>, number];
          if (!updated?.[0]) throw new AppError('VERSION_CONFLICT', { status: 409, details: { current_version: Number(lockedTeam.version) } });
          version = Number(updated[0].version);
          if (dto.contact_phone) {
            await manager.query('UPDATE rescue_team SET contact_phone=$2 WHERE id=$1', [teamId, dto.contact_phone]);
            await manager.query(
              "UPDATE team_member SET leader_phone=$3 WHERE team_id=$1 AND user_id=$2 AND member_role='LEADER' AND left_at IS NULL",
              [teamId, dto.user_id, dto.contact_phone],
            );
          }
          await this.audit(manager, session.userId, 'TEAM_LEADER_TRANSFERRED', 'rescue_team', teamId,
            { leader_user_id: oldLeaderId, version: Number(lockedTeam.version) },
            { leader_user_id: dto.user_id, version, idempotency_key: key });
        } else {
          const state = { leader_user_id: dto.user_id, version };
          await this.audit(manager, session.userId, 'TEAM_LEADER_TRANSFER_CONFIRMED', 'rescue_team', teamId,
            state, { ...state, idempotency_key: key });
        }
        return {
          status: 200,
          value: { team_id: teamId, leader_user_id: dto.user_id, version },
          resource: { type: 'rescue_team', id: teamId },
        };
      },
      replay: async (manager, resource) => {
        if (resource?.type !== 'rescue_team' || resource.id !== teamId) throw new AppError('INTERNAL_ERROR', { status: 500 });
        return this.replayLeaderTransfer(manager, teamId, key);
      },
    });
  }

  private async findTeam(queryable: DataSource | EntityManager, teamId: string, forUpdate = false): Promise<TeamRow> {
    const team = await this.queries.findTeam(queryable, teamId, forUpdate);
    if (!team) throw new AppError('NOT_FOUND', { status: 404 });
    return team;
  }

  private async assertCanManage(
    team: TeamRow,
    session: ReporterSession,
    queryable: Pick<DataSource | EntityManager, 'query'> = this.dataSource,
  ): Promise<void> {
    if (await this.canManage(team, session, queryable)) return;
    throw new AppError('FORBIDDEN', { status: 403 });
  }

  private async canManage(
    team: TeamRow,
    session: ReporterSession,
    queryable: Pick<DataSource | EntityManager, 'query'> = this.dataSource,
  ): Promise<boolean> {
    if (hasPermission(session.grants, 'TEAM_MANAGE_ANY', { campaignId: null })) return true;
    const leaders = await queryable.query(
      `SELECT 1 FROM team_member WHERE team_id=$1 AND user_id=$2 AND member_role='LEADER' AND left_at IS NULL LIMIT 1`,
      [team.id, session.userId],
    ) as unknown[];
    return leaders.length > 0;
  }

  private async assertCanRead(team: TeamRow, session: ReporterSession): Promise<void> {
    if (hasPermission(session.grants, 'TEAM_READ', { campaignId: null })) return;
    const members = await this.dataSource.query(
      'SELECT 1 FROM team_member WHERE team_id=$1 AND user_id=$2 AND left_at IS NULL LIMIT 1',
      [team.id, session.userId],
    ) as unknown[];
    if (!members.length) throw new AppError('FORBIDDEN', { status: 403 });
  }

  private assertCanTransfer(team: TeamRow, session: ReporterSession): void {
    if (!hasPermission(session.grants, 'TEAM_MANAGE_ANY', { campaignId: null })) throw new AppError('FORBIDDEN', { status: 403 });
  }

  private async assertEligibleLeader(userId: string): Promise<void> {
    const result = await this.sessions.teamLeaderEligibility(userId);
    if (result.eligible) return;
    if (result.reason === 'USER_NOT_FOUND') throw new AppError('NOT_FOUND', { status: 404 });
    throw new AppError('STATE_TRANSITION_INVALID', { status: 409 });
  }

  private async latestJoinedAt(manager: EntityManager, teamId: string, userId: string, fallback: Date | string): Promise<string> {
    const rows = await manager.query(
      `SELECT created_at FROM audit_log
        WHERE entity_type='team_member' AND entity_id=$1 AND action='TEAM_MEMBER_ADDED'
        ORDER BY created_at DESC,id DESC LIMIT 1`,
      [membershipEntityId(teamId, userId)],
    ) as Array<{ created_at: Date | string }>;
    return timestamp(rows[0]?.created_at ?? fallback);
  }

  private async replayAddedMember(
    manager: EntityManager,
    teamId: string,
    userId: string,
    key: string,
  ): Promise<TeamMembershipView> {
    const rows = await manager.query(
      `SELECT after_state,created_at FROM audit_log
        WHERE entity_type='team_member' AND entity_id=$1
          AND action IN ('TEAM_MEMBER_ADDED','TEAM_MEMBER_ADD_CONFIRMED')
          AND after_state->>'idempotency_key'=$2
        ORDER BY id DESC LIMIT 1`,
      [membershipEntityId(teamId, userId), key],
    ) as Array<{ after_state: Record<string, unknown>; created_at: Date | string }>;
    const row = rows[0];
    const snapshot = row?.after_state;
    if (!row || !snapshot || snapshot.team_id !== teamId || snapshot.user_id !== userId ||
        (snapshot.member_role !== 'LEADER' && snapshot.member_role !== 'MEMBER')) {
      throw new AppError('INTERNAL_ERROR', { status: 500 });
    }
    const joinedAt = typeof snapshot.joined_at === 'string' ? timestamp(snapshot.joined_at) : timestamp(row.created_at);
    return { team_id: teamId, user_id: userId, member_role: snapshot.member_role, joined_at: joinedAt };
  }

  private async replayLeaderTransfer(
    manager: EntityManager,
    teamId: string,
    key: string,
  ): Promise<Record<string, unknown>> {
    const rows = await manager.query(
      `SELECT after_state FROM audit_log
        WHERE entity_type='rescue_team' AND entity_id=$1
          AND action IN ('TEAM_LEADER_TRANSFERRED','TEAM_LEADER_TRANSFER_CONFIRMED')
          AND after_state->>'idempotency_key'=$2
        ORDER BY id DESC LIMIT 1`,
      [teamId, key],
    ) as Array<{ after_state: Record<string, unknown> }>;
    const snapshot = rows[0]?.after_state;
    if (!snapshot || typeof snapshot.leader_user_id !== 'string' || typeof snapshot.version !== 'number') {
      throw new AppError('INTERNAL_ERROR', { status: 500 });
    }
    return { team_id: teamId, leader_user_id: snapshot.leader_user_id, version: snapshot.version };
  }

  private async auditMember(
    manager: EntityManager,
    actorId: string,
    action: string,
    teamId: string,
    userId: string,
    before: Record<string, unknown> | null,
    after: Record<string, unknown>,
  ): Promise<string> {
    const rows = await manager.query(
      `INSERT INTO audit_log (actor_user_id,action,entity_type,entity_id,before_state,after_state)
       VALUES ($1,$2,'team_member',$3,$4::jsonb,$5::jsonb) RETURNING created_at`,
      [actorId, action, membershipEntityId(teamId, userId), before ? JSON.stringify(before) : null, JSON.stringify(after)],
    ) as Array<{ created_at: Date | string }>;
    if (!rows[0]) throw new AppError('INTERNAL_ERROR', { status: 500 });
    return timestamp(rows[0].created_at);
  }

  private async audit(
    manager: EntityManager,
    actorId: string,
    action: string,
    entityType: string,
    entityId: string,
    before: Record<string, unknown>,
    after: Record<string, unknown>,
  ): Promise<void> {
    await manager.query(
      `INSERT INTO audit_log (actor_user_id,action,entity_type,entity_id,before_state,after_state)
       VALUES ($1,$2,$3,$4,$5::jsonb,$6::jsonb)`,
      [actorId, action, entityType, entityId, JSON.stringify(before), JSON.stringify(after)],
    );
  }
}
