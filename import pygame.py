import pygame
import math
import random

pygame.init()
WIDTH, HEIGHT = 900, 600
HALF_W, HALF_H = WIDTH // 2, HEIGHT // 2
FPS = 60

screen = pygame.display.set_mode((WIDTH, HEIGHT))
pygame.display.set_caption("CYBER DOOM 3D")
clock = pygame.time.Clock()
font = pygame.font.SysFont("Consolas", 22, bold=True)
big_font = pygame.font.SysFont("Consolas", 48, bold=True)

# Карта уровня строками (# — стена, . — проход)
LEVEL = (
    "##########",
    "#........#",
    "#..##....#",
    "#........#",
    "#....##..#",
    "#........#",
    "#..#.....#",
    "#..#..#..#",
    "#........#",
    "##########",
)
TILE = 64
MAP_W, MAP_H = len(LEVEL[0]), len(LEVEL)

FOV = math.pi / 3
HALF_FOV = FOV / 2
NUM_RAYS = 180
DELTA_ANGLE = FOV / NUM_RAYS
MAX_DEPTH = 800
PROJ_COEFF = 3 * (NUM_RAYS / (2 * math.tan(HALF_FOV))) * TILE
SCALE = WIDTH // NUM_RAYS

px, py = TILE * 1.5, TILE * 1.5
p_angle = 0.0
hp = 100
score = 0
shoot_anim = 0
damage_flash = 0
enemies = []

def spawn_enemy():
    while True:
        gx = random.randint(1, MAP_W - 2)
        gy = random.randint(1, MAP_H - 2)
        if LEVEL[gy][gx] == ".":
            ex, ey = gx * TILE + TILE / 2, gy * TILE + TILE / 2
            if math.hypot(ex - px, ey - py) > TILE * 2.5:
                enemies.append([ex, ey, 100])
                break

for _ in range(5):
    spawn_enemy()

def is_wall(x, y):
    gx, gy = int(x // TILE), int(y // TILE)
    if 0 <= gx < MAP_W and 0 <= gy < MAP_H:
        return LEVEL[gy][gx] == "#"
    return True

def raycast():
    z_buffer = []
    cur_angle = p_angle - HALF_FOV
    for ray in range(NUM_RAYS):
        sin_a = math.sin(cur_angle)
        cos_a = math.cos(cur_angle)
        depth = 0
        hit = False
        shade = 1.0

        while depth < MAX_DEPTH:
            depth += 4
            tx = px + depth * cos_a
            ty = py + depth * sin_a
            if is_wall(tx, ty):
                hit = True
                if int((tx - 4 * cos_a) // TILE) != int(tx // TILE):
                    shade = 0.75
                break

        if hit:
            corr_depth = depth * math.cos(p_angle - cur_angle)
            z_buffer.append(corr_depth)
            proj_h = min(HEIGHT * 2, PROJ_COEFF / (corr_depth + 0.0001))
            fog = max(0.12, 1 - corr_depth / MAX_DEPTH)
            color = (int(20 * fog * shade), int(160 * fog * shade), int(255 * fog * shade))
            pygame.draw.rect(screen, color, (ray * SCALE, HALF_H - proj_h // 2, SCALE + 1, proj_h))
        else:
            z_buffer.append(MAX_DEPTH)

        cur_angle += DELTA_ANGLE
    return z_buffer

def draw_enemies(z_buffer):
    sorted_enemies = sorted(enemies, key=lambda e: math.hypot(e[0] - px, e[1] - py), reverse=True)
    for ex, ey, ehp in sorted_enemies:
        dx, dy = ex - px, ey - py
        dist = math.hypot(dx, dy)
        theta = math.atan2(dy, dx)
        gamma = (theta - p_angle + math.pi) % (2 * math.pi) - math.pi

        if abs(gamma) < HALF_FOV + 0.3 and dist > 20:
            corr_dist = dist * math.cos(gamma)
            proj_h = min(HEIGHT * 1.5, PROJ_COEFF / (corr_dist + 0.0001))
            proj_w = proj_h * 0.65
            screen_x = (gamma / FOV + 0.5) * WIDTH

            ray_idx = int(screen_x // SCALE)
            if 0 <= ray_idx < NUM_RAYS and corr_dist < z_buffer[ray_idx]:
                fog = max(0.2, 1 - corr_dist / MAX_DEPTH)
                body_color = (int(255 * fog), int(30 * fog), int(90 * fog))
                eye_color = (int(255 * fog), int(230 * fog), 0)

                rect = pygame.Rect(screen_x - proj_w / 2, HALF_H - proj_h * 0.4, proj_w, proj_h * 0.9)
                pygame.draw.rect(screen, body_color, rect, border_radius=6)
                pygame.draw.rect(screen, (255, 255, 255), rect, 2, border_radius=6)
                eye_y = rect.top + proj_h * 0.2
                pygame.draw.circle(screen, eye_color, (int(screen_x - proj_w * 0.2), int(eye_y)), max(2, int(proj_w * 0.08)))
                pygame.draw.circle(screen, eye_color, (int(screen_x + proj_w * 0.2), int(eye_y)), max(2, int(proj_w * 0.08)))

def draw_weapon_and_hud():
    pygame.draw.circle(screen, (0, 255, 180), (HALF_W, HALF_H), 6, 2)
    pygame.draw.line(screen, (0, 255, 180), (HALF_W - 12, HALF_H), (HALF_W + 12, HALF_H), 2)
    pygame.draw.line(screen, (0, 255, 180), (HALF_W, HALF_H - 12), (HALF_W, HALF_H + 12), 2)

    recoil = shoot_anim * 12
    gun_rect = pygame.Rect(HALF_W - 35, HEIGHT - 130 + recoil, 70, 140)
    pygame.draw.rect(screen, (40, 45, 65), gun_rect, border_radius=8)
    pygame.draw.rect(screen, (0, 240, 255), (HALF_W - 12, HEIGHT - 145 + recoil, 24, 50), border_radius=4)

    if shoot_anim > 0:
        pygame.draw.circle(screen, (255, 230, 50), (HALF_W, HEIGHT - 155 + recoil), 28)
        pygame.draw.circle(screen, (255, 100, 0), (HALF_W, HEIGHT - 155 + recoil), 16)

    mini_scale = 12
    for y in range(MAP_H):
        for x in range(MAP_W):
            c = (0, 140, 220) if LEVEL[y][x] == "#" else (20, 20, 35)
            pygame.draw.rect(screen, c, (15 + x * mini_scale, 15 + y * mini_scale, mini_scale - 1, mini_scale - 1))
    pygame.draw.circle(screen, (0, 255, 100), (int(15 + (px / TILE) * mini_scale), int(15 + (py / TILE) * mini_scale)), 3)
    for ex, ey, _ in enemies:
        pygame.draw.circle(screen, (255, 50, 90), (int(15 + (ex / TILE) * mini_scale), int(15 + (ey / TILE) * mini_scale)), 3)

    hp_text = font.render(f"HP: {max(0, int(hp))}%", True, (0, 255, 150) if hp > 35 else (255, 60, 90))
    sc_text = font.render(f"ФРАГИ: {score}", True, (255, 220, 50))
    screen.blit(hp_text, (20, HEIGHT - 45))
    screen.blit(sc_text, (WIDTH - 160, 20))

running = True
game_over = False

while running:
    clock.tick(FPS)
    for event in pygame.event.get():
        if event.type == pygame.QUIT:
            running = False
        if event.type == pygame.KEYDOWN:
            if event.key == pygame.K_ESCAPE:
                running = False
            if game_over and event.key == pygame.K_r:
                px, py, p_angle, hp, score = TILE * 1.5, TILE * 1.5, 0.0, 100, 0
                enemies.clear()
                for _ in range(5):
                    spawn_enemy()
                game_over = False
            elif not game_over and event.key == pygame.K_SPACE and shoot_anim == 0:
                shoot_anim = 4
                best_target = None
                best_dist = 9999
                for e in enemies:
                    dx, dy = e[0] - px, e[1] - py
                    dist = math.hypot(dx, dy)
                    gamma = (math.atan2(dy, dx) - p_angle + math.pi) % (2 * math.pi) - math.pi
                    if abs(gamma) < 0.14 and dist < best_dist:
                        blocked = False
                        for step in range(10, int(dist), 8):
                            if is_wall(px + step * math.cos(p_angle), py + step * math.sin(p_angle)):
                                blocked = True
                                break
                        if not blocked:
                            best_dist = dist
                            best_target = e
                if best_target:
                    best_target[2] -= 50
                    if best_target[2] <= 0:
                        enemies.remove(best_target)
                        score += 1
                        spawn_enemy()

    if not game_over:
        keys = pygame.key.get_pressed()
        move_speed = 3.6
        rot_speed = 0.045

        if keys[pygame.K_LEFT]:
            p_angle -= rot_speed
        if keys[pygame.K_RIGHT]:
            p_angle += rot_speed

        nx, ny = px, py
        if keys[pygame.K_w] or keys[pygame.K_UP]:
            nx += math.cos(p_angle) * move_speed
            ny += math.sin(p_angle) * move_speed
        if keys[pygame.K_s] or keys[pygame.K_DOWN]:
            nx -= math.cos(p_angle) * move_speed
            ny -= math.sin(p_angle) * move_speed
        if keys[pygame.K_a]:
            nx += math.sin(p_angle) * move_speed
            ny -= math.cos(p_angle) * move_speed
        if keys[pygame.K_d]:
            nx -= math.sin(p_angle) * move_speed
            ny += math.cos(p_angle) * move_speed

        if not is_wall(nx, py):
            px = nx
        if not is_wall(px, ny):
            py = ny

        for e in enemies:
            dx, dy = px - e[0], py - e[1]
            dist = math.hypot(dx, dy)
            if dist > 28:
                vx, vy = (dx / dist) * 1.4, (dy / dist) * 1.4
                if not is_wall(e[0] + vx, e[1]):
                    e[0] += vx
                if not is_wall(e[0], e[1] + vy):
                    e[1] += vy
            else:
                hp -= 0.4
                damage_flash = 3
                if hp <= 0:
                    game_over = True

        if shoot_anim > 0:
            shoot_anim -= 1

    screen.fill((10, 10, 24))
    pygame.draw.rect(screen, (22, 24, 38), (0, HALF_H, WIDTH, HALF_H))

    z_buf = raycast()
    draw_enemies(z_buf)
    draw_weapon_and_hud()

    if damage_flash > 0:
        flash_surf = pygame.Surface((WIDTH, HEIGHT))
        flash_surf.set_alpha(80)
        flash_surf.fill((255, 0, 50))
        screen.blit(flash_surf, (0, 0))
        damage_flash -= 1

    if game_over:
        over_surf = pygame.Surface((WIDTH, HEIGHT))
        over_surf.set_alpha(180)
        over_surf.fill((5, 5, 15))
        screen.blit(over_surf, (0, 0))
        t1 = big_font.render("ВЫ ПОГИБЛИ", True, (255, 50, 90))
        t2 = font.render(f"Уничтожено врагов: {score} | Нажмите R для рестарта", True, (255, 255, 255))
        screen.blit(t1, (HALF_W - t1.get_width() // 2, HALF_H - 50))
        screen.blit(t2, (HALF_W - t2.get_width() // 2, HALF_H + 20))

    pygame.display.flip()

pygame.quit()
