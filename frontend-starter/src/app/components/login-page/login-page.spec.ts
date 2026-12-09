import { ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { provideRouter } from '@angular/router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from '../../shared/services/auth.service';
import { LoginPageComponent } from './login-page';

describe('LoginPageComponent', () => {
  let fixture: ComponentFixture<LoginPageComponent> | undefined;

  afterEach(() => {
    fixture?.destroy();
    TestBed.resetTestingModule();
  });

  it('leaves demo credentials blank by default', async () => {
    await TestBed.configureTestingModule({
      imports: [LoginPageComponent],
      providers: [
        {
          provide: AuthService,
          useValue: {
            token: signal(null),
            login: vi.fn(),
            logout: vi.fn(),
          },
        },
        provideRouter([]),
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(LoginPageComponent);
    fixture.detectChanges();

    const email = fixture.nativeElement.querySelector(
      'input[formControlName="email"]',
    ) as HTMLInputElement;
    const password = fixture.nativeElement.querySelector(
      'input[formControlName="password"]',
    ) as HTMLInputElement;

    expect(email.value).toBe('');
    expect(password.value).toBe('');
    expect(fixture.componentInstance.registrationAvailable).toBe(true);
    expect(
      fixture.nativeElement.querySelector('a[routerLink="/register"]'),
    ).not.toBeNull();
  });
});
