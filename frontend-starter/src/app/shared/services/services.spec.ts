import { TestBed } from '@angular/core/testing';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import {
  HttpClient,
  provideHttpClient,
  withInterceptors,
} from '@angular/common/http';
import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import { AuthService } from './auth.service';
import { TrackService } from './track.service';
import { authInterceptor } from '../interceptors/auth.interceptor';
import { authGuard } from '../guards/auth.guard';
import { provideRouter, Router } from '@angular/router';

const storageData = new Map<string, string>();
const storage = {
  getItem(key: string) {
    return storageData.get(key) ?? null;
  },
  setItem(key: string, value: string) {
    storageData.set(key, value);
  },
  removeItem(key: string) {
    storageData.delete(key);
  },
  clear() {
    storageData.clear();
  },
} as unknown as Storage;

describe('HTTP services and authentication', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: storage,
    });
    TestBed.configureTestingModule({
      providers: [
        AuthService,
        TrackService,
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        provideRouter([]),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    localStorage.clear();
  });

  afterEach(() => {
    http.verify();
    localStorage.clear();
    TestBed.resetTestingModule();
  });

  it('posts login credentials to the authentication endpoint', () => {
    const service = TestBed.inject(AuthService);
    const response = {
      token: 'test-token',
      user: { id: 'user-1', name: 'Test', email: 'test@example.com', isDemo: false },
    };

    service.login('test@example.com', 'password').subscribe((result) => {
      expect(result).toEqual(response);
    });

    const request = http.expectOne('/api/auth/login');
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({
      email: 'test@example.com',
      password: 'password',
    });
    request.flush(response);
    expect(TestBed.inject(AuthService).token()).toBe('test-token');
  });

  it('passes pagination and title filters to the tracks endpoint', () => {
    const service = TestBed.inject(TrackService);
    const page = { items: [], page: 2, limit: 10, total: 0, pages: 1 };

    service.list(2, 10, 'demo').subscribe((result) => {
      expect(result).toEqual(page);
    });

    const request = http.expectOne(
      (candidate) => candidate.url === '/api/tracks',
    );
    expect(request.request.method).toBe('GET');
    expect(request.request.params.get('page')).toBe('2');
    expect(request.request.params.get('limit')).toBe('10');
    expect(request.request.params.get('title')).toBe('demo');
    request.flush(page);
  });

  it('adds a bearer token through the interceptor', () => {
    localStorage.setItem('gpc_token', 'test-token');
    const service = TestBed.inject(AuthService);
    service.token.set('test-token');
    const client = TestBed.inject(HttpClient);

    client.get('/api/tracks').subscribe();

    const request = http.expectOne('/api/tracks');
    expect(request.request.headers.get('Authorization')).toBe(
      'Bearer test-token',
    );
    request.flush({ items: [], page: 1, limit: 5, total: 0, pages: 1 });
  });

  it('redirects unauthenticated users to login', () => {
    const service = TestBed.inject(AuthService);
    service.token.set(null);
    const router = TestBed.inject(Router);

    const result = TestBed.runInInjectionContext(() =>
      authGuard({} as never, {} as never),
    );

    expect(result).toEqual(router.createUrlTree(['/login']));
  });
});
