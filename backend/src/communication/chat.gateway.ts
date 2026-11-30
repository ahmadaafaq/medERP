import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  OnGatewayConnection,
  OnGatewayDisconnect,
  MessageBody,
  ConnectedSocket,
} from '@nestjs/websockets';
import { Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Server, Socket } from 'socket.io';
import { TenantSchemaService } from '../database/tenant-schema.service';
import { UserRole } from '../common/enums/role.enum';
import { JwtPayload } from '../auth/strategies/jwt.strategy';
import {
  authenticateSocketClient,
  checkWsCorsOrigin,
} from '../common/utils/ws-auth.util';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@WebSocketGateway({
  cors: {
    origin: checkWsCorsOrigin,
    credentials: true,
  },
  namespace: 'chat',
})
export class ChatGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer()
  server: Server;

  private readonly logger = new Logger(ChatGateway.name);

  constructor(
    private readonly jwtService: JwtService,
    private readonly tenantSchemaService: TenantSchemaService,
  ) {}

  handleConnection(client: Socket) {
    const user = authenticateSocketClient(client, this.jwtService);
    if (!user) {
      this.logger.warn(`Rejected unauthenticated Chat WebSocket client: ${client.id}`);
      client.emit('error', { message: 'Unauthorized' });
      client.disconnect(true);
      return;
    }

    if (user.tenantSlug) {
      client.join(`tenant:${user.tenantSlug}`);
    }
    this.logger.log(
      `Chat client connected: ${client.id} user=${user.sub} tenant=${user.tenantSlug || '-'}`,
    );
  }

  handleDisconnect(client: Socket) {
    this.logger.log(`Chat client disconnected: ${client.id}`);
  }

  @SubscribeMessage('chat:join-group')
  async handleJoinGroup(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { groupId: string; tenantSlug?: string },
  ) {
    const user = (client.data as any)?.user as JwtPayload | undefined;
    if (!user) {
      client.disconnect(true);
      return { event: 'chat:error', message: 'Unauthorized' };
    }

    const groupId = String(data?.groupId || '').trim();
    if (!UUID_REGEX.test(groupId)) {
      return { event: 'chat:error', message: 'Invalid chat group identifier' };
    }

    // Derive tenant scope strictly from authenticated JWT unless SUPER_ADMIN
    const rawTenant =
      user.role === UserRole.SUPER_ADMIN
        ? data?.tenantSlug || user.tenantSlug || ''
        : user.tenantSlug || '';
    const resolvedSlug = this.tenantSchemaService.resolveTenantSlug(rawTenant);

    if (!resolvedSlug || !/^[a-z0-9-]+$/.test(resolvedSlug)) {
      return { event: 'chat:error', message: 'Forbidden: missing tenant context' };
    }

    const schema = `tenant_${resolvedSlug}`;
    try {
      const isPrivileged =
        user.role === UserRole.SUPER_ADMIN ||
        user.role === UserRole.COLLEGE_ADMIN;

      if (isPrivileged) {
        const groupRows = await this.tenantSchemaService.queryInTenant(
          resolvedSlug,
          `SELECT id FROM "${schema}".chat_groups WHERE id = $1 LIMIT 1`,
          [groupId],
        );
        if (!groupRows.length) {
          return { event: 'chat:error', message: 'Chat group not found in tenant' };
        }
      } else {
        const identityCandidates = [
          user.sub,
          user.usr_id,
          user.emp_id,
          user.email,
        ]
          .filter(Boolean)
          .map((v) => String(v));

        if (identityCandidates.length === 0) {
          return { event: 'chat:error', message: 'Forbidden: user identity missing' };
        }

        const memberRows = await this.tenantSchemaService.queryInTenant(
          resolvedSlug,
          `SELECT 1 FROM "${schema}".chat_group_members
           WHERE chat_group_id = $1 AND user_id::text = ANY($2::text[])
           LIMIT 1`,
          [groupId, identityCandidates],
        );
        if (!memberRows.length) {
          this.logger.warn(
            `Blocked unauthorized group join: user=${user.sub} tenant=${resolvedSlug} group=${groupId}`,
          );
          return { event: 'chat:error', message: 'Forbidden: not a member of this group' };
        }
      }
    } catch (err: any) {
      this.logger.error(`Error validating group membership for ${groupId}: ${err?.message}`);
      return { event: 'chat:error', message: 'Unable to verify group membership' };
    }

    const room = `group:${groupId}`;
    client.join(room);
    this.logger.log(`Client ${client.id} (user=${user.sub}) joined ${room}`);
    return { event: 'chat:joined', groupId };
  }

  @SubscribeMessage('chat:leave-group')
  handleLeaveGroup(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { groupId: string },
  ) {
    if (data?.groupId) {
      client.leave(`group:${data.groupId}`);
      this.logger.log(`Client ${client.id} left group:${data.groupId}`);
      return { event: 'chat:left', groupId: data.groupId };
    }
  }

  @SubscribeMessage('chat:typing')
  handleTyping(
    @ConnectedSocket() client: Socket,
    @MessageBody()
    data: { groupId: string; userName: string; isTyping: boolean },
  ) {
    const user = (client.data as any)?.user as JwtPayload | undefined;
    if (!user || !data?.groupId) return;

    const room = `group:${data.groupId}`;
    if (!client.rooms.has(room)) return;

    client.to(room).emit('chat:user-typing', {
      groupId: data.groupId,
      userName: data.userName || user.email,
      isTyping: Boolean(data.isTyping),
    });
  }
}
