import {
  Controller,
  Get,
  Post,
  Query,
  Body,
  HttpCode,
  HttpStatus,
  Header,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { MenuRegistryService } from './menu-registry.service';
import { FirmsService } from './firms.service';
import { QueryMenuRegistryDto, SeedMenuRegistryDto } from './dto/menu-registry.dto';
import { Roles } from '../common/decorators/roles.decorator';
import { UserRole } from '../common/enums/role.enum';

@ApiTags('Menu Registry')
@ApiBearerAuth()
@Controller('menu-registry')
export class MenuRegistryController {
  constructor(
    private readonly menuRegistryService: MenuRegistryService,
    private readonly firmsService: FirmsService,
  ) {}

  @Get()
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.COLLEGE_ADMIN, UserRole.HOD, UserRole.DQAC)
  @Header('Cache-Control', 'no-store, no-cache, must-revalidate')
  async getMenuRegistry(@Query() query: QueryMenuRegistryDto) {
    return await this.menuRegistryService.getRegistry(query.role, query.firm_mode);
  }

  @Post('seed')
  @Roles(UserRole.SUPER_ADMIN)
  @HttpCode(HttpStatus.OK)
  async seedMenuRegistry(@Body() dto?: SeedMenuRegistryDto) {
    const result = dto?.items && dto.items.length > 0
      ? await this.menuRegistryService.seedManifest(dto.items)
      : await this.menuRegistryService.seedFromFile();
    this.firmsService.clearPermissionsCache();
    return result;
  }
}
