import { Component, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { AuthService } from '../../shared/services/auth.service';

@Component({
  imports: [ReactiveFormsModule],
  templateUrl: './profile-page.html',
  styleUrl: './profile-page.css',
})
export class ProfilePageComponent {
  readonly auth = inject(AuthService);
  readonly error = signal('');
  readonly form = new FormGroup({
    name: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
  });

  load(): void {
    this.error.set('');
    this.auth.profile().subscribe({
      next: (user) => {
        console.debug('[ProfilePage] Profile loaded', user.id);
        this.form.setValue({ name: user.name });
      },
      error: (error: { error?: { message?: string } }) => {
        console.error('[ProfilePage] Failed to load profile', error);
        this.error.set(error.error?.message ?? 'Unable to load your profile.');
      },
    });
  }

  save(): void {
    if (!this.auth.token()) {
      this.error.set('You must be signed in to update your account.');
      return;
    }

    this.error.set('');
    this.auth.update(this.form.getRawValue().name).subscribe({
      next: (user) => console.debug('[ProfilePage] Profile updated', user.id),
      error: (error: { error?: { message?: string } }) => {
        console.error('[ProfilePage] Failed to update profile', error);
        this.error.set(error.error?.message ?? 'Unable to update your profile.');
      },
    });
  }
}
