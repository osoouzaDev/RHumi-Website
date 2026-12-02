import { TestBed } from '@angular/core/testing';
import { ApiResponse, AuthService } from './auth.service';

function jsonResponse<T>(payload: ApiResponse<T>, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('AuthService', () => {
  let authService: AuthService;
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    localStorage.clear();
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    TestBed.configureTestingModule({});
    authService = TestBed.inject(AuthService);
  });

  afterEach(() => {
    localStorage.clear();
    vi.unstubAllGlobals();
    TestBed.resetTestingModule();
  });

  it('should authenticate against the API and store its verified user session', async () => {
    const token = { token_type: 'Bearer', expires_in: 600 };
    const user = {
      id: 'user-id',
      userLogin: 'ana@example.com',
      classificacao: 'HR_ADMIN',
    };
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ status: 'success', data: token }))
      .mockResolvedValueOnce(jsonResponse({ status: 'success', data: user }));

    await authService.loginComEmail('ana@example.com', 'secure-password');

    const loginRequest = fetchMock.mock.calls[0][1] as RequestInit;
    const profileRequest = fetchMock.mock.calls[1][1] as RequestInit;
    expect(fetchMock.mock.calls[0][0]).toBe('http://localhost:8000/api/auth/login');
    expect(loginRequest.method).toBe('POST');
    expect(loginRequest.body).toBe(
      JSON.stringify({ email: 'ana@example.com', senha: 'secure-password' })
    );
    expect(fetchMock.mock.calls[1][0]).toBe('http://localhost:8000/api/auth/me');
    expect(new Headers(profileRequest.headers).get('Authorization')).toBeNull();
    expect(authService.currentUser()).toEqual(user);
    expect(authService.isAuthenticated()).toBe(true);
    expect(localStorage.getItem('rhumi_access_token')).toBeNull();
    expect(localStorage.getItem('rhumi_refresh_token')).toBeNull();
  });

  it('should load all active users through the paginated API endpoint', async () => {
    const user = {
      id: 'user-id',
      login: 'ana@example.com',
      nome: 'Ana Silva',
      email: 'ana@example.com',
      classificacao: 'HR_ADMIN',
      ativo: true,
      data_criacao: '2026-03-09T12:00:00.000Z',
      data_atualizacao: '2026-03-09T12:00:00.000Z',
    };
    authService.saveSession({ id: 'user-id', userLogin: 'ana@example.com', classificacao: 'HR_ADMIN' });
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse({
          status: 'success',
          data: {
            dados: [user, { ...user, id: 'inactive-user', ativo: false }],
            meta: { pagina: 1, por_pagina: 100, total: 3, total_paginas: 2 },
          },
        })
      )
      .mockResolvedValueOnce(
        jsonResponse({
          status: 'success',
          data: {
            dados: [{ ...user, id: 'user-id-2' }],
            meta: { pagina: 2, por_pagina: 100, total: 3, total_paginas: 2 },
          },
        })
      );

    const users = await authService.listarUsuariosAtivos();

    expect(users).toHaveLength(2);
    const firstRequest = fetchMock.mock.calls[0][1] as RequestInit;
    expect(fetchMock.mock.calls[0][0]).toBe(
      'http://localhost:8000/api/usuarios?ativo=true&por_pagina=100&pagina=1'
    );
    expect(new Headers(firstRequest.headers).get('Authorization')).toBeNull();
    expect(fetchMock.mock.calls[1][0]).toBe(
      'http://localhost:8000/api/usuarios?ativo=true&por_pagina=100&pagina=2'
    );
  });

  it('should fetch advertised vacancies without requiring a session', async () => {
    const vacancies = [{
      id: 'vacancy-id',
      titulo: 'Analista',
      setor: 'Pessoas',
      localidade: 'Remoto',
      tipo_contrato: 'CLT' as const,
      descricao: 'Descrição',
      status: 'ABERTA' as const,
      created_at: '2026-11-12T12:00:00.000Z',
    }];
    fetchMock.mockResolvedValueOnce(jsonResponse({ status: 'success', data: vacancies }));

    await expect(authService.listarVagasPublicas()).resolves.toEqual(vacancies);
    expect(fetchMock.mock.calls[0][0]).toBe('http://localhost:8000/api/public/vagas');
    expect(new Headers(fetchMock.mock.calls[0][1].headers).get('Authorization')).toBeNull();
  });

  it('should create candidate accounts, apply for vacancies, and load their applications', async () => {
    const profile = {
      id: 'candidate-id',
      userLogin: 'ana@example.com',
      classificacao: 'CANDIDATE',
    };
    const application = {
      id: 'application-id',
      id_candidato: 'application-id',
      nome: 'Ana Silva',
      email: 'ana@example.com',
      telefone: null,
      id_vaga: 'vacancy-id',
      vaga_titulo: 'Analista',
      status: 'NOVA' as const,
      created_at: '2026-11-12T12:00:00.000Z',
    };
    fetchMock
      .mockResolvedValueOnce(jsonResponse({
        status: 'success',
        data: {
          token_type: 'Bearer',
          expires_in: 600,
          profile,
        },
      }, 201))
      .mockResolvedValueOnce(jsonResponse({ status: 'success', data: application }, 201))
      .mockResolvedValueOnce(jsonResponse({ status: 'success', data: [application] }));

    await authService.registrarCandidato({
      nome: 'Ana Silva',
      email: 'ana@example.com',
      telefone: null,
      senha: 'senha-segura-123',
    });
    await expect(authService.candidatarVaga('vacancy-id')).resolves.toEqual(application);
    await expect(authService.listarMinhasCandidaturas()).resolves.toEqual([application]);

    expect(authService.currentUser()).toEqual(profile);
    expect(localStorage.getItem('rhumi_access_token')).toBeNull();
    expect(fetchMock.mock.calls[0][0]).toBe('http://localhost:8000/api/public/candidatos');
    expect(JSON.parse((fetchMock.mock.calls[0][1] as RequestInit).body as string)).toEqual({
      nome: 'Ana Silva',
      email: 'ana@example.com',
      telefone: null,
      senha: 'senha-segura-123',
    });
    expect(fetchMock.mock.calls[1][0]).toBe('http://localhost:8000/api/candidato/candidaturas');
    expect(new Headers((fetchMock.mock.calls[1][1] as RequestInit).headers).get('Authorization')).toBeNull();
  });

  it('should load and persist journey checklist changes through the authenticated endpoints', async () => {
    authService.saveSession({ id: 'user-id', userLogin: 'ana@example.com', classificacao: 'HR_ADMIN' });
    const journeys = [
      {
        employee: {
          id: 'employee-id',
          login: 'ana@example.com',
          nome: 'Ana Silva',
          email: 'ana@example.com',
          classificacao: 'EMPLOYEE',
          ativo: true,
          data_criacao: '2026-03-09T12:00:00.000Z',
          data_atualizacao: '2026-03-09T12:00:00.000Z',
        },
        stages: [
          {
            key: 'pre-boarding',
            title: 'Pré-boarding',
            description: 'Preparação',
            indicator: { type: 'boolean' as const, title: 'Pronto?', description: 'Preparativos' },
            tasks: [
              {
                key: 'documentos-admissionais-enviados',
                title: 'Documentos enviados',
                concluida: false,
                concluida_em: null,
              },
            ],
          },
        ],
      },
    ];
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ status: 'success', data: journeys }))
      .mockResolvedValueOnce(jsonResponse({
        status: 'success',
        data: { atualizado: true, concluida_em: '2026-03-09T17:04:00.000Z' },
      }))
      .mockResolvedValueOnce(jsonResponse({ status: 'success', data: { atualizado: true } }));

    await expect(authService.listarJornadas()).resolves.toEqual(journeys);
    await authService.atualizarTarefaJornada(
      'employee-id',
      'pre-boarding',
      'documentos-admissionais-enviados',
      true,
    );
    await authService.reabrirEtapaJornada('employee-id', 'pre-boarding');

    expect(fetchMock.mock.calls[0][0]).toBe('http://localhost:8000/api/jornadas');
    expect(fetchMock.mock.calls[1][0]).toBe(
      'http://localhost:8000/api/jornadas/employee-id/etapas/pre-boarding/tarefas/documentos-admissionais-enviados',
    );
    const updateRequest = fetchMock.mock.calls[1][1] as RequestInit;
    expect(updateRequest.method).toBe('PATCH');
    expect(JSON.parse(updateRequest.body as string)).toEqual({ concluida: true });
    expect(fetchMock.mock.calls[2][0]).toBe(
      'http://localhost:8000/api/jornadas/employee-id/etapas/pre-boarding',
    );
    expect((fetchMock.mock.calls[2][1] as RequestInit).method).toBe('DELETE');
  });

  it('should update employee profile fields through the protected user endpoint', async () => {
    authService.saveSession({ id: 'user-id', userLogin: 'ana@example.com', classificacao: 'HR_ADMIN' });
    const updatedUser = {
      id: 'user-id',
      login: 'ana@example.com',
      nome: 'Ana Silva',
      email: 'ana@example.com',
      classificacao: 'EMPLOYEE',
      ativo: true,
      data_criacao: '2026-03-09T12:00:00.000Z',
      data_atualizacao: '2026-03-10T12:00:00.000Z',
      setor: 'Tecnologia',
      cargo: 'Analista',
    };
    fetchMock.mockResolvedValueOnce(jsonResponse({ status: 'success', data: updatedUser }));

    const result = await authService.atualizarUsuario('user-id', {
      nome: 'Ana Silva',
      email: 'ana@example.com',
      classificacao: 'EMPLOYEE',
      ativo: true,
      setor: 'Tecnologia',
      cargo: 'Analista',
    });

    const request = fetchMock.mock.calls[0][1] as RequestInit;
    expect(result).toEqual(updatedUser);
    expect(fetchMock.mock.calls[0][0]).toBe('http://localhost:8000/api/usuarios/user-id');
    expect(request.method).toBe('PUT');
    expect(new Headers(request.headers).get('Authorization')).toBeNull();
    expect(JSON.parse(request.body as string)).toMatchObject({ setor: 'Tecnologia', cargo: 'Analista' });
  });

  it('should create an employee through the authenticated users endpoint', async () => {
    authService.saveSession({ id: 'user-id', userLogin: 'ana@example.com', classificacao: 'HR_ADMIN' });
    const createdUser = {
      id: 'user-id',
      login: 'ana@example.com',
      nome: 'Ana Silva',
      email: 'ana@example.com',
      classificacao: 'EMPLOYEE',
      ativo: true,
      data_criacao: '2026-03-09T12:00:00.000Z',
      data_atualizacao: '2026-03-09T12:00:00.000Z',
      codigo_colaborador: '0042',
      setor: 'Tecnologia',
    };
    fetchMock.mockResolvedValueOnce(jsonResponse({ status: 'success', data: createdUser }));

    await expect(authService.criarUsuario({
      login: 'ana@example.com',
      nome: 'Ana Silva',
      email: 'ana@example.com',
      senha: 'secure-password',
      classificacao: 'EMPLOYEE',
      ativo: true,
      setor: 'Tecnologia',
    })).resolves.toEqual(createdUser);

    const request = fetchMock.mock.calls[0][1] as RequestInit;
    expect(fetchMock.mock.calls[0][0]).toBe('http://localhost:8000/api/usuarios');
    expect(request.method).toBe('POST');
    expect(new Headers(request.headers).get('Authorization')).toBeNull();
    expect(JSON.parse(request.body as string)).toMatchObject({
      login: 'ana@example.com',
      email: 'ana@example.com',
      nome: 'Ana Silva',
      senha: 'secure-password',
      setor: 'Tecnologia',
    });
  });

  it('should send an administrative password reset to the dedicated endpoint', async () => {
    authService.saveSession({ id: 'user-id', userLogin: 'ana@example.com', classificacao: 'HR_ADMIN' });
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));

    await expect(authService.redefinirSenhaUsuario('user/id', 'new-secure-password')).resolves.toBeUndefined();

    const request = fetchMock.mock.calls[0][1] as RequestInit;
    expect(fetchMock.mock.calls[0][0]).toBe('http://localhost:8000/api/usuarios/user%2Fid/reset-senha');
    expect(request.method).toBe('PATCH');
    expect(new Headers(request.headers).get('Authorization')).toBeNull();
    expect(JSON.parse(request.body as string)).toEqual({ nova_senha: 'new-secure-password' });
  });

  it('should load sector options from the authenticated API endpoint', async () => {
    authService.saveSession({ id: 'user-id', userLogin: 'ana@example.com', classificacao: 'HR_ADMIN' });
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        status: 'success',
        data: ['Tecnologia', 'Contábil', 'Fiscal'],
      })
    );

    await expect(authService.listarSetores()).resolves.toEqual(['Tecnologia', 'Contábil', 'Fiscal']);
    const request = fetchMock.mock.calls[0][1] as RequestInit;
    expect(fetchMock.mock.calls[0][0]).toBe('http://localhost:8000/api/setores');
    expect(new Headers(request.headers).get('Authorization')).toBeNull();
  });

  it('should authenticate with a collaborator code through the dedicated API endpoint', async () => {
    const user = {
      id: 'user-id',
      userLogin: 'ana@example.com',
      classificacao: 'EMPLOYEE',
    };
    fetchMock
      .mockResolvedValueOnce(jsonResponse({
        status: 'success',
        data: { token_type: 'Bearer', expires_in: 600 },
      }))
      .mockResolvedValueOnce(jsonResponse({ status: 'success', data: user }));

    await authService.loginComCodigo('0042');

    expect(fetchMock.mock.calls[0][0]).toBe('http://localhost:8000/api/auth/login/codigo');
    expect(JSON.parse((fetchMock.mock.calls[0][1] as RequestInit).body as string)).toEqual({
      codigo_colaborador: '0042',
    });
    expect(fetchMock.mock.calls[1][0]).toBe('http://localhost:8000/api/auth/me');
    expect(authService.currentUser()).toEqual(user);
    expect(authService.isAuthenticated()).toBe(true);
  });

  it('should share one cookie refresh across concurrent requests that receive 401', async () => {
    authService.saveSession({ id: 'user-id', userLogin: 'ana@example.com', classificacao: 'HR_ADMIN' });
    let protectedRequests = 0;
    let refreshRequests = 0;
    fetchMock.mockImplementation((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/api/auth/refresh')) {
        refreshRequests += 1;
        return Promise.resolve(jsonResponse({
          status: 'success',
          data: { token_type: 'Bearer', expires_in: 600 },
        }));
      }
      protectedRequests += 1;
      return Promise.resolve(
        protectedRequests <= 2
          ? jsonResponse({ status: 'error', message: 'Unauthorized' }, 401)
          : jsonResponse({ status: 'success', data: [] })
      );
    });

    const responses = await Promise.all([
      authService.fetchWithSession('http://localhost:8000/api/usuarios'),
      authService.fetchWithSession('http://localhost:8000/api/calendario/eventos'),
    ]);

    expect(responses.every((response) => response.ok)).toBe(true);
    expect(refreshRequests).toBe(1);
    expect(protectedRequests).toBe(4);
    expect(fetchMock.mock.calls.every(([, init]) => init.credentials === 'include')).toBe(true);
    expect(fetchMock.mock.calls.every(([, init]) =>
      new Headers(init.headers).get('Authorization') === null
    )).toBe(true);
  });

  it('should clear the client session when the refresh cookie is rejected', async () => {
    authService.saveSession({ id: 'user-id', userLogin: 'ana@example.com', classificacao: 'HR_ADMIN' });
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ status: 'error', message: 'Unauthorized' }, 401))
      .mockResolvedValueOnce(jsonResponse({ status: 'error', message: 'Unauthorized' }, 401));

    await expect(authService.fetchWithSession('http://localhost:8000/api/usuarios'))
      .rejects.toThrow('Sua sessão expirou. Entre novamente para continuar.');
    expect(authService.currentUser()).toBeNull();
    expect(authService.isAuthenticated()).toBe(false);
  });

  it('should reject malformed collaborator codes without calling the API', async () => {
    await expect(authService.loginComCodigo('42')).rejects.toThrow(
      'Informe um código de colaborador válido com 4 dígitos.'
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('should clear the local session after calling the API logout endpoint', async () => {
    authService.saveSession({ id: 'user-id', userLogin: 'ana@example.com', classificacao: 'HR_ADMIN' });
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));

    await authService.logout();

    const logoutRequest = fetchMock.mock.calls[0][1] as RequestInit;
    expect(fetchMock.mock.calls[0][0]).toBe('http://localhost:8000/api/auth/logout');
    expect(logoutRequest.method).toBe('POST');
    expect(new Headers(logoutRequest.headers).get('Authorization')).toBeNull();
    expect(localStorage.getItem('rhumi_access_token')).toBeNull();
    expect(authService.isAuthenticated()).toBe(false);
  });
});
