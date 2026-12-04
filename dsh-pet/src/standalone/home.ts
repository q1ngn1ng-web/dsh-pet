/**
 * 独立模式的 home 选择：让「项目本地的配置」优先于共享的 `$DSH_HOME`。
 *
 * 为什么要选：DSH 宿主与独立模式读的是同一份 `$DSH_HOME/dsh-pet/main-config.jsonc`，
 * 在 DSH 里把宠物关掉（display=none）会把独立模式的小窗一起关掉，开发时表现为「猫凭空消失」。
 * 把 home 落到当前目录后两份配置各自独立，插件那边怎么点都不影响这里。
 * 必须始终成立：选择结果只由入参决定，调用方据此把 `DSH_HOME` 指向同一处，
 * 否则宿主半侧的 userRoot（宠物素材、记忆、语音缓存）会和这里分裂成两套。
 * @module dsh-pet/src/standalone/home
 */
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';

/** 本地 home 的目录名：放在项目根，随 `.gitignore` 忽略，不进版本库。 */
export const LOCAL_HOME_DIR_NAME = '.dsh-pet-home';

/** home 的来源，决定启动横幅怎么写。 */
export type HomeSource = 'flag' | 'local' | 'default';

/** 选中的 home 与它的来源。 */
export interface HomeChoice {
  /** 作为 `DSH_HOME` 使用的目录。 */
  home: string;
  /** `flag` = `--home`；`local` = 当前目录的本地 home；`default` = 共享的 `$DSH_HOME`/`~/.dsh`。 */
  source: HomeSource;
}

/** 选择的输入；全部由调用方提供，函数本身不读环境、不读磁盘。 */
export interface HomeInput {
  /** `--home` 的值；相对路径按 `cwd` 解析。 */
  flag?: string;
  /** 是否显式要求本地 home（`--local`）。 */
  local: boolean;
  /** 当前工作目录。 */
  cwd: string;
  /** 当前目录下的本地 home 是否已存在。 */
  localExists: boolean;
  /** 兜底 home：已解析好的 `$DSH_HOME`，或 `~/.dsh`。 */
  defaultHome: string;
}

/**
 * 按优先级选 home：`--home` → `--local` → 已存在的本地 home → 共享 home。
 *
 * 本地 home 一旦存在就自动优先，是为了让「第一次用 `--local` 建好」之后
 * 直接 `npm run standalone` 也落在本地，不必每次都带参数。
 *
 * @param input - 选择所需的全部事实。
 * @returns 选中的目录与来源。
 */
export function chooseHome(input: HomeInput): HomeChoice {
  if (input.flag) {
    const home = isAbsolute(input.flag) ? input.flag : resolve(input.cwd, input.flag);
    return { home, source: 'flag' };
  }
  if (input.local || input.localExists) {
    return { home: join(input.cwd, LOCAL_HOME_DIR_NAME), source: 'local' };
  }
  return { home: input.defaultHome, source: 'default' };
}

/** `prepareHome` 的结果：在 {@link HomeChoice} 之上补充「这次做了什么」。 */
export interface PreparedHome extends HomeChoice {
  /** 这次新建了本地 home（首次 `--local`）。 */
  created: boolean;
  /** 初始化本地 home 时从共享 home 复制过来的用户配置；没复制时为 undefined。 */
  copiedFrom?: string;
}

/** 启动横幅上的一句话说明。 */
export function describeHomeSource(source: HomeSource): string {
  if (source === 'flag') return '--home 指定';
  if (source === 'local') return '当前目录，独立于 DSH';
  return '共享 $DSH_HOME（与 DSH 插件同一份）';
}

/** 本地 home 里的用户主配置路径（与 `configPathsFor` 的口径一致）。 */
export function localUserFileOf(home: string): string {
  return join(home, 'dsh-pet', 'main-config.jsonc');
}

/**
 * 选 home，并在首次使用本地 home 时把它初始化出来。
 *
 * 首次初始化会从共享 home 复制一份用户主配置：用户已有的音色、模型、环境设置不必重填，
 * 复制之后两边互不影响。已存在的本地配置绝不覆盖。
 *
 * @param input - 选项、当前目录、兜底 home，以及共享 home 里的用户配置路径。
 * @returns 选中的 home、来源，以及是否新建/复制。
 */
export function prepareHome(input: {
  options: { home?: string; local: boolean };
  cwd: string;
  defaultHome: string;
  sharedUserFile?: string;
}): PreparedHome {
  const choice = chooseHome({
    ...(input.options.home === undefined ? {} : { flag: input.options.home }),
    local: input.options.local,
    cwd: input.cwd,
    localExists: existsSync(join(input.cwd, LOCAL_HOME_DIR_NAME)),
    defaultHome: input.defaultHome,
  });
  if (choice.source !== 'local') return { ...choice, created: false };

  const created = !existsSync(choice.home);
  mkdirSync(choice.home, { recursive: true });

  const target = localUserFileOf(choice.home);
  const shared = input.sharedUserFile;
  if (created && shared && existsSync(shared) && !existsSync(target)) {
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(shared, target);
    return { ...choice, created, copiedFrom: shared };
  }
  return { ...choice, created };
}
